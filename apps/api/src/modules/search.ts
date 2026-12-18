import type { FastifyInstance } from "fastify";
import { searchSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import type { Sql } from "../db/client.js";
import { parse } from "../lib/validate.js";
import { requireMember } from "../lib/membership.js";
import { feedFilters, notBlocked } from "../lib/safety.js";
import { cursorSchema, feedPage, selectPosts, visible } from "./posts.js";

/** Treat %, _ and \ in what someone typed as ordinary characters in LIKE patterns. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, "\\$&");

/**
 * Every word must appear, and each may be the start of a longer one: "volta wat" -> 'volta':* & 'wat':*.
 * Only letters, digits and underscores reach to_tsquery, so nothing typed can break its syntax.
 */
export function toPrefixQuery(q: string): string | null {
  const words = q.match(/[\p{L}\p{M}\p{N}_]+/gu);
  return words ? words.slice(0, 10).map((w) => `${w}:*`).join(" & ") : null;
}

/** Members of the community by handle or name. Never matches (or returns) email addresses. */
async function searchPeople(sql: Sql, viewer: string, communityId: string, q: string, limit: number, now: Date) {
  const term = q.replace(/^@/, "");
  if (!term) return [];
  const like = likeEscape(term);
  return sql.begin(async (tx) => {
    // Two swapped letters in a short name ("Mensha") score about 0.57; the default cutoff is 0.6.
    await tx`SELECT set_config('pg_trgm.word_similarity_threshold', '0.5', true)`;
    return tx`
    SELECT pr.user_id AS id, pr.handle, pr.display_name AS "displayName", pr.avatar_url AS "avatarUrl", pr.bio, m.affiliation
    FROM profiles pr
    JOIN users u ON u.id = pr.user_id AND u.status = 'active'
    JOIN memberships m ON m.user_id = pr.user_id AND m.community_id = ${communityId} AND m.status = 'active'
      AND (m.expires_at IS NULL OR m.expires_at > ${now})
    WHERE ${notBlocked(sql, viewer, sql`pr.user_id`)}
      AND (pr.handle::text ILIKE ${`%${like}%`} OR pr.display_name ILIKE ${`%${like}%`}
           -- close spellings, once there's enough text to compare
           OR (${term.length >= 4} AND (${term} <% pr.display_name OR ${term} <% pr.handle::text)))
    ORDER BY CASE
               WHEN lower(pr.handle::text) = lower(${term}) THEN 0
               WHEN pr.handle::text ILIKE ${`${like}%`} THEN 1
               WHEN pr.display_name ILIKE ${`${like}%`} OR pr.display_name ILIKE ${`% ${like}%`} THEN 2
               WHEN pr.handle::text ILIKE ${`%${like}%`} OR pr.display_name ILIKE ${`%${like}%`} THEN 3
               ELSE 4 END,
             pr.follower_count DESC, pr.handle
    LIMIT ${limit}`;
  });
}

/** Hashtags with at least one visible voice, so removed voices don't leave their tags findable. */
async function searchHashtags(sql: Sql, communityId: string, q: string, limit: number) {
  const term = q.replace(/[#\s]/g, ""); // "volta hall" finds #VoltaHall
  if (!term) return [];
  const like = likeEscape(term);
  return sql`
    SELECT h.tag::text AS tag, COALESCE(h.display, h.tag::text) AS display,
           count(*)::int AS posts, count(DISTINCT p.author_id)::int AS authors
    FROM hashtags h
    JOIN post_hashtags ph ON ph.hashtag_id = h.id
    JOIN posts p ON p.id = ph.post_id AND ${visible(sql)}
    WHERE h.community_id = ${communityId} AND h.tag::text ILIKE ${`%${like}%`}
    GROUP BY h.id
    ORDER BY (lower(h.tag::text) = lower(${term})) DESC, (h.tag::text ILIKE ${`${like}%`}) DESC, count(*) DESC, h.tag
    LIMIT ${limit}`;
}

export function searchRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  // Search inside one community (docs/07 §3). Voices are paged, newest first; people and hashtags are a short ranked list.
  app.get<{ Params: { slug: string } }>("/communities/:slug/search", async (req) => {
    const userId = await ctx.requireUser(req);
    const { q, type } = parse(searchSchema, req.query);
    const { cursor, limit } = parse(cursorSchema, req.query);
    const now = ctx.now();
    const community = await requireMember(sql, userId, req.params.slug, now);

    if (type === "users") return { data: await searchPeople(sql, userId, community.id, q, limit, now), nextCursor: null };
    if (type === "hashtags") return { data: await searchHashtags(sql, community.id, q, limit), nextCursor: null };

    const query = toPrefixQuery(q);
    if (!query) return { data: [], nextCursor: null };
    const rows = await sql<Parameters<typeof feedPage>[3]>`
      ${selectPosts(sql, userId)}
      WHERE p.community_id = ${community.id} AND p.kind <> 'revoice' AND ${visible(sql)}
        AND to_tsvector('english', p.body) @@ to_tsquery('english', ${query})
        AND ${feedFilters(sql, userId, now)}
        ${cursor ? sql`AND p.id < ${cursor}` : sql``}
      ORDER BY p.id DESC LIMIT ${limit + 1}`;
    return feedPage(sql, userId, now, rows, limit);
  });
}
