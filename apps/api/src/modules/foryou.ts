import type { FastifyInstance } from "fastify";
import { paginationSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError } from "../lib/errors.js";
import { requireMember } from "../lib/membership.js";
import { mix, rankCandidates, windowStart } from "../lib/ranking.js";
import { feedFilters } from "../lib/safety.js";
import { parse } from "../lib/validate.js";
import { hydrate, selectPosts, visible } from "./posts.js";

const CACHE_MS = 30 * 60_000;
const CACHE_MAX = 500;

/**
 * Where the reader is. The order is fixed at `asOf` (when they opened the feed), so nothing repeats or gets
 * skipped while they scroll. `r` = an offset in the ranked part; `o` = older voices, after a given one.
 */
type Cursor = { asOf: Date; offset: number } | { asOf: Date; after: string };

function readCursor(raw: string, now: Date): Cursor {
  const m = /^(?:r\.(\d{1,15})\.(\d{1,4})|o\.(\d{1,15})\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}))$/.exec(raw);
  const asOf = new Date(Number(m?.[1] ?? m?.[3]));
  if (!m || asOf > now) throw new ApiError(422, "validation_failed", "That page link isn't valid. Refresh the feed.");
  return m[4] ? { asOf, after: m[4] } : { asOf, offset: Number(m[2]) };
}

export function forYouRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  // Ranked orders of recent readers: opening the feed ranks afresh, later pages reuse it. Only a shortcut: after a restart the order is worked out again.
  const cache = new Map<string, { ids: string[]; until: number }>();
  async function ranked(viewer: string, communityId: string, asOf: Date, opening: boolean): Promise<string[]> {
    const key = `${viewer}:${communityId}:${asOf.getTime()}`;
    const now = ctx.now().getTime();
    const hit = cache.get(key);
    if (!opening && hit && hit.until > now) return hit.ids;
    const { items, follows } = await rankCandidates(sql, viewer, communityId, asOf);
    const ids = mix(items, follows);
    for (const [k, v] of cache) if (v.until <= now || cache.size >= CACHE_MAX) cache.delete(k); else break;
    cache.set(key, { ids, until: now + CACHE_MS });
    return ids;
  }

  // The best voices of the last 48 hours, then older ones newest first, so a quiet week never looks empty.
  app.get<{ Params: { slug: string } }>("/communities/:slug/timeline/for-you", async (req) => {
    const userId = await ctx.requireUser(req);
    const { cursor, limit } = parse(paginationSchema, req.query);
    const community = await requireMember(sql, userId, req.params.slug, ctx.now());
    const at: Cursor = cursor ? readCursor(cursor, ctx.now()) : { asOf: ctx.now(), offset: 0 };
    type Row = Parameters<typeof hydrate>[3][number];
    const rows: Row[] = [];
    // Checked again on every page: someone may have been blocked or a voice removed since.
    const shown = sql`${visible(sql)} AND ${feedFilters(sql, userId, ctx.now())}`;

    if ("offset" in at) {
      const ids = await ranked(userId, community.id, at.asOf, !cursor);
      const pageIds = ids.slice(at.offset, at.offset + limit);
      if (pageIds.length) {
        const found = await sql<Row[]>`${selectPosts(sql, userId)} WHERE p.id IN ${sql(pageIds)} AND ${shown}`;
        const byId = new Map(found.map((r) => [r.id, r]));
        rows.push(...pageIds.flatMap((id) => byId.get(id) ?? []));
      }
      const next = at.offset + limit;
      if (next < ids.length) {
        return { data: await hydrate(sql, userId, ctx.now(), rows), nextCursor: `r.${at.asOf.getTime()}.${next}` };
      }
    }

    const room = limit - rows.length;
    const older = await sql<Row[]>`
      ${selectPosts(sql, userId)}
      WHERE p.community_id = ${community.id} AND p.kind IN ('original','quote') AND p.author_id <> ${userId}
        AND p.created_at <= ${windowStart(at.asOf)} AND ${shown}
        ${"after" in at ? sql`AND p.id < ${at.after}` : sql``}
      ORDER BY p.id DESC LIMIT ${room + 1}`;
    const items = older.slice(0, room);
    rows.push(...items);
    const last = items.at(-1)?.id;
    const nextCursor = older.length <= room ? null : last ? `o.${at.asOf.getTime()}.${last}` : `r.${at.asOf.getTime()}.9999`;
    return { data: await hydrate(sql, userId, ctx.now(), rows), nextCursor };
  });
}
