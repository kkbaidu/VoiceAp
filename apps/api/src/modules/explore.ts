import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Ctx } from "../app.js";
import type { Sql } from "../db/client.js";
import { notFound } from "../lib/errors.js";
import { notAwaitingReview } from "../lib/screening.js";
import { parse } from "../lib/validate.js";
import { requireMember } from "../lib/membership.js";
import { cursorSchema, feedPage, selectPosts, visible } from "./posts.js";
import { feedFilters, notBlocked } from "../lib/safety.js";

/**
 * Trending (docs/07 §2.4), hashtags only for now.
 *  cur   = unique authors using the tag in the last 60 minutes
 *  base  = average unique authors per hour in the same 2-hour slot (±1 h) on each of the previous 7 days
 *  trend if cur >= MIN_AUTHORS and (cur+1)/(base+1) >= 2 and >= 60% of the posts are visible
 *  score = z * log2(1 + cur), z = (cur - base) / sqrt(base + 1)
 * Phrases, decay, hysteresis and moderator controls come with the Redis pipeline.
 */
export const TREND_MIN_AUTHORS = 5;
const TREND_LIMIT = 20;
const POPULAR_MIN_AUTHORS = 2;

export interface Trend { tag: string; display: string; authors: number; posts: number; score: number }

export async function computeTrends(sql: Sql, communityId: string, now: Date): Promise<Trend[]> {
  const hour = 3_600_000;
  return sql<Trend[]>`
    WITH recent AS (
      SELECT h.tag::text AS tag, COALESCE(h.display, h.tag::text) AS display,
             count(DISTINCT p.author_id) FILTER (WHERE p.deleted_at IS NULL AND p.moderation_state = 'visible' AND ${notAwaitingReview(sql)})::int AS authors,
             count(*) FILTER (WHERE p.deleted_at IS NULL AND p.moderation_state = 'visible' AND ${notAwaitingReview(sql)})::int AS posts,
             count(*)::int AS all_posts,
             h.id AS hashtag_id
      FROM post_hashtags ph
      JOIN posts p ON p.id = ph.post_id
      JOIN hashtags h ON h.id = ph.hashtag_id
      WHERE p.community_id = ${communityId} AND p.created_at > ${new Date(now.getTime() - hour)} AND p.created_at <= ${now}
      GROUP BY h.id
    ),
    baseline AS (
      SELECT r.hashtag_id,
             COALESCE(sum(d.authors), 0)::float / (7 * 2) AS base
      FROM recent r
      LEFT JOIN LATERAL (
        SELECT count(DISTINCT p.author_id) AS authors
        FROM generate_series(1, 7) AS day
        JOIN post_hashtags ph ON ph.hashtag_id = r.hashtag_id
        JOIN posts p ON p.id = ph.post_id
          AND p.created_at >  ${now}::timestamptz - make_interval(days => day) - interval '1 hour'
          AND p.created_at <= ${now}::timestamptz - make_interval(days => day) + interval '1 hour'
        GROUP BY day
      ) d ON true
      GROUP BY r.hashtag_id
    )
    SELECT r.tag, r.display, r.authors, r.posts,
           round(((r.authors - b.base) / sqrt(b.base + 1) * log(2, 1 + r.authors))::numeric, 3)::float AS score
    FROM recent r JOIN baseline b USING (hashtag_id)
    WHERE r.authors >= ${TREND_MIN_AUTHORS}
      AND (r.authors + 1) / (b.base + 1) >= 2
      AND r.posts >= 0.6 * r.all_posts
    ORDER BY score DESC, r.authors DESC
    LIMIT ${TREND_LIMIT}`;
}

/** Fallback while volume is low: tags used by the most different people this week. */
async function popularThisWeek(sql: Sql, communityId: string, now: Date) {
  return sql<{ tag: string; display: string; authors: number; posts: number }[]>`
    SELECT h.tag::text AS tag, COALESCE(h.display, h.tag::text) AS display,
           count(DISTINCT p.author_id)::int AS authors, count(*)::int AS posts
    FROM post_hashtags ph
    JOIN posts p ON p.id = ph.post_id
    JOIN hashtags h ON h.id = ph.hashtag_id
    WHERE p.community_id = ${communityId} AND p.created_at > ${new Date(now.getTime() - 7 * 86_400_000)}
      AND p.deleted_at IS NULL AND p.moderation_state = 'visible' AND ${notAwaitingReview(sql)}
    GROUP BY h.id
    HAVING count(DISTINCT p.author_id) >= ${POPULAR_MIN_AUTHORS}
    ORDER BY authors DESC, posts DESC, max(p.created_at) DESC
    LIMIT 10`;
}

const tagParams = z.object({ slug: z.string(), tag: z.string().regex(/^[\p{L}\p{N}_]{1,50}$/u, "Not a valid hashtag") });

export function exploreRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  app.get<{ Params: { slug: string } }>("/communities/:slug/trends", async (req) => {
    const userId = await ctx.requireUser(req);
    const community = await requireMember(sql, userId, req.params.slug, ctx.now());
    const [trending, popular] = await Promise.all([
      computeTrends(sql, community.id, ctx.now()),
      popularThisWeek(sql, community.id, ctx.now()),
    ]);
    const context = `Trending in ${community.short_name}`;
    return {
      data: {
        trending: trending.map((t, i) => ({ rank: i + 1, tag: t.tag, display: t.display, authors: t.authors, posts: t.posts, context })),
        popular: popular.filter((p) => !trending.some((t) => t.tag === p.tag)),
      },
    };
  });

  // Voices with a hashtag, newest first.
  app.get<{ Params: { slug: string; tag: string } }>("/communities/:slug/hashtags/:tag/posts", async (req) => {
    const userId = await ctx.requireUser(req);
    const { slug, tag } = parse(tagParams, req.params);
    const { cursor, limit } = parse(cursorSchema, req.query);
    const community = await requireMember(sql, userId, slug, ctx.now());
    const [h] = await sql<{ id: string; display: string }[]>`
      SELECT id, COALESCE(display, tag::text) AS display FROM hashtags WHERE community_id = ${community.id} AND tag = ${tag}`;
    if (!h) return { data: [], nextCursor: null, hashtag: { tag: tag.toLowerCase(), display: tag } };
    const rows = await sql<Parameters<typeof feedPage>[3]>`
      ${selectPosts(sql, userId)}
      JOIN post_hashtags ph ON ph.post_id = p.id AND ph.hashtag_id = ${h.id}
      WHERE ${visible(sql)} AND ${feedFilters(sql, userId, ctx.now())} ${cursor ? sql`AND p.id < ${cursor}` : sql``}
      ORDER BY p.id DESC LIMIT ${limit + 1}`;
    return { ...(await feedPage(sql, userId, ctx.now(), rows, limit)), hashtag: { tag: tag.toLowerCase(), display: h.display } };
  });

  // A person's voices in one community (the Profile "Voices" list). Viewer must be a member.
  app.get<{ Params: { slug: string; handle: string } }>("/communities/:slug/users/:handle/posts", async (req) => {
    const userId = await ctx.requireUser(req);
    const { cursor, limit } = parse(cursorSchema, req.query);
    const community = await requireMember(sql, userId, req.params.slug, ctx.now());
    const [author] = await sql<{ user_id: string }[]>`SELECT user_id FROM profiles WHERE handle = ${req.params.handle}`;
    if (!author) throw notFound("That person");
    // Their voices, replies, quotes and revoices (a revoice shows the original, if you can see it).
    const rows = await sql<Parameters<typeof feedPage>[3]>`
      ${selectPosts(sql, userId)}
      WHERE p.author_id = ${author.user_id} AND p.community_id = ${community.id} AND ${visible(sql)} AND ${notBlocked(sql, userId)}
        ${cursor ? sql`AND p.id < ${cursor}` : sql``}
      ORDER BY p.id DESC LIMIT ${limit + 1}`;
    return feedPage(sql, userId, ctx.now(), rows, limit);
  });
}
