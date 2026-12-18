import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createPostSchema, extractHashtagsWithDisplay, extractMentions, paginationSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import type { Queryable, Sql } from "../db/client.js";
import { ApiError, notFound } from "../lib/errors.js";
import { parse } from "../lib/validate.js";
import { newId } from "../lib/ids.js";
import { requireMember } from "../lib/membership.js";
import { firstLink, linkJson, saveLink } from "../lib/links.js";
import { claimMedia, mediaJson } from "../lib/media.js";
import { notify, unnotify } from "../lib/notify.js";
import { screenVoice } from "../lib/screening.js";
import { feedFilters, isBlockedEitherWay, notBlocked, requireCanAct } from "../lib/safety.js";

type Params = { slug: string };
type IdParams = { id: string };
const idParams = z.object({ id: z.uuid("Not a valid id") });
export const cursorSchema = paginationSchema.extend({ cursor: z.uuid().optional() });

/** Columns every post response needs; viewer state is computed for `viewer`. */
export function selectPosts(sql: Sql, viewer: string) {
  return sql`
    SELECT p.id, p.kind, p.body, p.reply_to_id AS "replyToId", p.root_id AS "rootId",
           p.quote_of_id AS "quoteOfId", p.revoice_of_id AS "revoiceOfId",
           p.like_count AS "likeCount", p.reply_count AS "replyCount",
           p.revoice_count AS "revoiceCount", p.quote_count AS "quoteCount", p.created_at AS "createdAt",
           c.slug AS "communitySlug",
           json_build_object('id', pr.user_id, 'handle', pr.handle, 'displayName', pr.display_name,
                             'avatarUrl', pr.avatar_url, 'affiliation', m.affiliation) AS author,
           EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ${viewer}) AS "likedByViewer",
           EXISTS (SELECT 1 FROM posts rv WHERE rv.revoice_of_id = p.id AND rv.author_id = ${viewer}
                     AND rv.kind = 'revoice' AND rv.deleted_at IS NULL) AS "revoicedByViewer",
           EXISTS (SELECT 1 FROM bookmarks b WHERE b.post_id = p.id AND b.user_id = ${viewer}) AS "bookmarkedByViewer",
           ARRAY(SELECT lower(mp.handle) FROM mentions mn JOIN profiles mp ON mp.user_id = mn.mentioned_user_id
                 WHERE mn.post_id = p.id) AS mentions,
           ${mediaJson(sql)} AS media, ${linkJson(sql)} AS link,
           (${canShare(sql)}) AS "canShare"
    FROM posts p
    JOIN communities c ON c.id = p.community_id
    JOIN profiles pr ON pr.user_id = p.author_id
    LEFT JOIN memberships m ON m.user_id = p.author_id AND m.community_id = p.community_id`;
}

/** For queries with `posts p` and the author's `profiles pr`: may people outside read it through a link? */
export const canShare = (sql: Sql) => sql`p.shareable AND pr.allow_sharing AND p.kind <> 'revoice' AND p.deleted_at IS NULL AND p.moderation_state = 'visible'`;

export const visible = (sql: Sql) => sql`p.deleted_at IS NULL AND p.moderation_state = 'visible'`;

type Row = { id: string; kind: string; quoteOfId: string | null; revoiceOfId: string | null; [k: string]: unknown };

/**
 * Fill in what feeds need beyond one row:
 * - a quote gets `quoted` (the voice inside it), or null if that voice is gone or hidden from the viewer;
 * - a revoice gets `revoiceOf` (the original, itself with `quoted`). Revoices of voices the viewer
 *   can't or doesn't want to see (deleted, hidden, blocked, muted, muted words) are dropped.
 */
export async function hydrate(sql: Sql, viewer: string, now: Date, rows: Row[]): Promise<Row[]> {
  const attachQuotes = async (list: Row[]) => {
    const ids = [...new Set(list.map((r) => r.quoteOfId).filter((x): x is string => !!x))];
    const quoted = ids.length
      ? await sql<Row[]>`${selectPosts(sql, viewer)} WHERE p.id IN ${sql(ids)} AND ${visible(sql)} AND ${notBlocked(sql, viewer)}`
      : [];
    const byId = new Map(quoted.map((q) => [q.id, q]));
    for (const r of list) if (r.kind === "quote") r.quoted = (r.quoteOfId && byId.get(r.quoteOfId)) || null;
  };
  const revoiced = [...new Set(rows.map((r) => r.revoiceOfId).filter((x): x is string => !!x))];
  const originals = revoiced.length
    ? await sql<Row[]>`${selectPosts(sql, viewer)} WHERE p.id IN ${sql(revoiced)} AND ${visible(sql)} AND ${feedFilters(sql, viewer, now)}`
    : [];
  await attachQuotes([...rows, ...originals]);
  const byId = new Map(originals.map((o) => [o.id, o]));
  const out: Row[] = [];
  for (const r of rows) {
    if (r.kind !== "revoice") { out.push(r); continue; }
    const o = r.revoiceOfId ? byId.get(r.revoiceOfId) : undefined;
    if (o) out.push({ ...r, revoiceOf: o });
  }
  return out;
}

/** A feed page: the cursor comes from the rows read, before revoices of unseen voices are dropped. */
export async function feedPage(sql: Sql, viewer: string, now: Date, rows: Row[], limit: number) {
  const items = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? items[items.length - 1]!.id : null;
  return { data: await hydrate(sql, viewer, now, items), nextCursor };
}

export function page<T extends { id: string }>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  return { data: items, nextCursor: rows.length > limit ? items[items.length - 1]!.id : null };
}

/** Load a voice the viewer may see (they must be a member of its community). Revoice rows are not voices of their own. */
export async function loadPostForMember(ctx: Ctx, viewer: string, postId: string) {
  const [p] = await ctx.sql<{ id: string; slug: string; author_id: string; root_id: string | null; community_id: string }[]>`
    SELECT p.id, c.slug, p.author_id, p.root_id, p.community_id FROM posts p JOIN communities c ON c.id = p.community_id
    WHERE p.id = ${postId} AND p.kind <> 'revoice' AND p.deleted_at IS NULL AND p.moderation_state IN ('visible','limited')`;
  if (!p) throw notFound("That voice");
  try {
    await requireMember(ctx.sql, viewer, p.slug, ctx.now());
  } catch {
    throw notFound("That voice"); // don't reveal posts in communities you're not in
  }
  if (await isBlockedEitherWay(ctx.sql, viewer, p.author_id)) throw notFound("That voice");
  return p;
}

/** Record @mentions of members of the community and tell them, except people already notified about this voice. */
async function recordMentions(tx: Queryable, a: { postId: string; authorId: string; communityId: string; body: string; skip: string[]; now: Date }) {
  const handles = extractMentions(a.body);
  if (!handles.length) return;
  const people = await tx<{ user_id: string }[]>`
    SELECT pr.user_id FROM profiles pr
    JOIN memberships m ON m.user_id = pr.user_id AND m.community_id = ${a.communityId} AND m.status = 'active'
    JOIN users u ON u.id = pr.user_id AND u.status = 'active'
    WHERE lower(pr.handle::text) IN ${tx(handles)} AND pr.user_id <> ${a.authorId}`;
  for (const { user_id } of people) {
    await tx`INSERT INTO mentions (post_id, mentioned_user_id) VALUES (${a.postId}, ${user_id}) ON CONFLICT DO NOTHING`;
    if (!a.skip.includes(user_id)) {
      await notify(tx, { recipientId: user_id, actorId: a.authorId, type: "mention", communityId: a.communityId, postId: a.postId, now: a.now });
    }
  }
}

export function postRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;
  const one = async (viewer: string, id: string) => {
    const [post] = await sql<Row[]>`${selectPosts(sql, viewer)} WHERE p.id = ${id}`;
    return (await hydrate(sql, viewer, ctx.now(), [post!]))[0];
  };

  app.post<{ Params: Params }>("/communities/:slug/posts", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const input = parse(createPostSchema, req.body);
    const community = await requireMember(sql, userId, req.params.slug, ctx.now(), { mustAcceptRules: true });
    await requireCanAct(sql, userId, community.id, ctx.now(), { posting: true });

    const id = newId();
    const { support } = await sql.begin(async (tx) => {
      let rootId: string | null = null;
      const notified: string[] = [];
      if (input.replyToId) {
        const [parent] = await tx<{ id: string; root_id: string | null; author_id: string }[]>`
          SELECT id, root_id, author_id FROM posts WHERE id = ${input.replyToId} AND community_id = ${community.id}
            AND kind <> 'revoice' AND deleted_at IS NULL AND moderation_state = 'visible' FOR UPDATE`;
        if (!parent || (await isBlockedEitherWay(tx, userId, parent.author_id))) throw notFound("The voice you're replying to");
        rootId = parent.root_id ?? parent.id;
        await tx`UPDATE posts SET reply_count = reply_count + 1 WHERE id = ${parent.id}`;
        notified.push(parent.author_id);
      }
      let quoted: { author_id: string } | undefined;
      if (input.quoteOfId) {
        // Quotes stay inside the community: a voice from elsewhere can't be carried into this feed (ADR-0013).
        [quoted] = await tx<{ author_id: string }[]>`
          SELECT author_id FROM posts WHERE id = ${input.quoteOfId} AND community_id = ${community.id}
            AND kind <> 'revoice' AND deleted_at IS NULL AND moderation_state = 'visible' FOR UPDATE`;
        if (!quoted || (await isBlockedEitherWay(tx, userId, quoted.author_id))) throw notFound("The voice you're quoting");
        await tx`UPDATE posts SET quote_count = quote_count + 1 WHERE id = ${input.quoteOfId}`;
      }
      // Photos or a quoted voice already fill that space.
      const url = input.media.length || input.quoteOfId ? null : firstLink(input.body);
      const linkId = url ? await saveLink(tx, url, ctx.now()) : null;
      const kind = input.replyToId ? "reply" : input.quoteOfId ? "quote" : "original";
      await tx`
        INSERT INTO posts (id, community_id, author_id, kind, reply_to_id, root_id, quote_of_id, body, media_count, link_id, shareable, created_at)
        VALUES (${id}, ${community.id}, ${userId}, ${kind}, ${input.replyToId ?? null}, ${rootId},
                ${input.quoteOfId ?? null}, ${input.body}, ${input.media.length}, ${linkId}, ${input.shareable}, ${ctx.now()})`;
      for (const [position, m] of input.media.entries()) {
        await claimMedia(tx, { id: m.id, userId, purpose: "post", alt: m.alt, now: ctx.now() });
        await tx`INSERT INTO post_media (post_id, media_id, position) VALUES (${id}, ${m.id}, ${position})`;
      }
      for (const { tag, display } of extractHashtagsWithDisplay(input.body)) {
        const [h] = await tx<{ id: string }[]>`
          INSERT INTO hashtags (id, community_id, tag, display) VALUES (${newId()}, ${community.id}, ${tag}, ${display})
          ON CONFLICT (community_id, tag) DO UPDATE SET tag = hashtags.tag RETURNING id`;
        await tx`INSERT INTO post_hashtags (post_id, hashtag_id) VALUES (${id}, ${h!.id}) ON CONFLICT DO NOTHING`;
      }
      if (notified[0]) {
        await notify(tx, { recipientId: notified[0], actorId: userId, type: "reply", communityId: community.id, postId: id, now: ctx.now() });
      }
      if (quoted) {
        await notify(tx, { recipientId: quoted.author_id, actorId: userId, type: "quote", communityId: community.id, postId: id, now: ctx.now() });
        notified.push(quoted.author_id);
      }
      await recordMentions(tx, { postId: id, authorId: userId, communityId: community.id, body: input.body, skip: notified, now: ctx.now() });
      return screenVoice(tx, { id, authorId: userId, communityId: community.id, body: input.body, alts: input.media.flatMap((m) => m.alt ?? []), now: ctx.now() });
    });
    // `support`: the voice suggests its author is struggling, so the app offers help. Only they are told.
    return reply.status(201).send({ data: await one(userId, id), ...(support ? { support } : {}) });
  });

  // Everything posted in the community, newest first: voices and quotes, not replies or revoices.
  app.get<{ Params: Params }>("/communities/:slug/timeline/latest", async (req) => {
    const userId = await ctx.requireUser(req);
    const { cursor, limit } = parse(cursorSchema, req.query);
    const community = await requireMember(sql, userId, req.params.slug, ctx.now());
    const rows = await sql<Row[]>`
      ${selectPosts(sql, userId)}
      WHERE p.community_id = ${community.id} AND p.kind IN ('original','quote') AND ${visible(sql)}
        AND ${feedFilters(sql, userId, ctx.now())}
        ${cursor ? sql`AND p.id < ${cursor}` : sql``}
      ORDER BY p.id DESC LIMIT ${limit + 1}`;
    return feedPage(sql, userId, ctx.now(), rows, limit);
  });

  // People you follow (and you), in this community only: voices, replies, quotes and revoices.
  app.get<{ Params: Params }>("/communities/:slug/timeline/following", async (req) => {
    const userId = await ctx.requireUser(req);
    const { cursor, limit } = parse(cursorSchema, req.query);
    const community = await requireMember(sql, userId, req.params.slug, ctx.now());
    const rows = await sql<Row[]>`
      ${selectPosts(sql, userId)}
      WHERE p.community_id = ${community.id} AND ${visible(sql)}
        AND (p.author_id = ${userId} OR p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ${userId}))
        AND ${feedFilters(sql, userId, ctx.now())}
        ${cursor ? sql`AND p.id < ${cursor}` : sql``}
      ORDER BY p.id DESC LIMIT ${limit + 1}`;
    return feedPage(sql, userId, ctx.now(), rows, limit);
  });

  app.get<{ Params: IdParams }>("/posts/:id", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await loadPostForMember(ctx, userId, id);
    return { data: await one(userId, id) };
  });

  // The post plus its replies, oldest first.
  app.get<{ Params: IdParams }>("/posts/:id/thread", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const { cursor, limit } = parse(cursorSchema, req.query);
    await loadPostForMember(ctx, userId, id);
    const rows = await sql<Row[]>`
      ${selectPosts(sql, userId)}
      WHERE p.reply_to_id = ${id} AND ${visible(sql)} AND ${notBlocked(sql, userId)} ${cursor ? sql`AND p.id > ${cursor}` : sql``}
      ORDER BY p.id ASC LIMIT ${limit + 1}`;
    return { data: { post: await one(userId, id), replies: await feedPage(sql, userId, ctx.now(), rows, limit) } };
  });

  // Quote revoices of a voice, newest first.
  app.get<{ Params: IdParams }>("/posts/:id/quotes", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const { cursor, limit } = parse(cursorSchema, req.query);
    await loadPostForMember(ctx, userId, id);
    const rows = await sql<Row[]>`
      ${selectPosts(sql, userId)}
      WHERE p.quote_of_id = ${id} AND ${visible(sql)} AND ${feedFilters(sql, userId, ctx.now())} ${cursor ? sql`AND p.id < ${cursor}` : sql``}
      ORDER BY p.id DESC LIMIT ${limit + 1}`;
    return feedPage(sql, userId, ctx.now(), rows, limit);
  });

  // Delete your own voice (or undo a revoice by its id). Counts on the voice it pointed at go down.
  app.delete<{ Params: IdParams }>("/posts/:id", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await sql.begin(async (tx) => {
      const [d] = await tx<{ kind: string; reply_to_id: string | null; quote_of_id: string | null; revoice_of_id: string | null }[]>`
        UPDATE posts SET deleted_at = ${ctx.now()} WHERE id = ${id} AND author_id = ${userId} AND deleted_at IS NULL
        RETURNING kind, reply_to_id, quote_of_id, revoice_of_id`;
      if (!d) throw notFound("That voice");
      if (d.reply_to_id) await tx`UPDATE posts SET reply_count = greatest(reply_count - 1, 0) WHERE id = ${d.reply_to_id}`;
      if (d.quote_of_id) await tx`UPDATE posts SET quote_count = greatest(quote_count - 1, 0) WHERE id = ${d.quote_of_id}`;
      if (d.revoice_of_id) {
        await tx`UPDATE posts SET revoice_count = greatest(revoice_count - 1, 0) WHERE id = ${d.revoice_of_id}`;
        await unnotify(tx, { actorId: userId, type: "revoice", postId: d.revoice_of_id });
      }
    });
    return reply.status(204).send();
  });

  app.post<{ Params: IdParams }>("/posts/:id/like", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const post = await loadPostForMember(ctx, userId, id);
    await requireCanAct(sql, userId, post.community_id, ctx.now());
    const row = await sql.begin(async (tx) => {
      const inserted = await tx`INSERT INTO likes (user_id, post_id) VALUES (${userId}, ${id}) ON CONFLICT DO NOTHING RETURNING post_id`;
      const [r] = await tx<{ likeCount: number }[]>`
        UPDATE posts SET like_count = like_count + ${inserted.length} WHERE id = ${id} RETURNING like_count AS "likeCount"`;
      if (inserted.length) {
        await notify(tx, { recipientId: post.author_id, actorId: userId, type: "like", communityId: post.community_id, postId: id, now: ctx.now() });
      }
      return r!;
    });
    return { data: { liked: true, likeCount: row.likeCount } };
  });

  app.delete<{ Params: IdParams }>("/posts/:id/like", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await loadPostForMember(ctx, userId, id);
    const row = await sql.begin(async (tx) => {
      const deleted = await tx`DELETE FROM likes WHERE user_id = ${userId} AND post_id = ${id} RETURNING post_id`;
      const [r] = await tx<{ likeCount: number }[]>`
        UPDATE posts SET like_count = like_count - ${deleted.length} WHERE id = ${id} RETURNING like_count AS "likeCount"`;
      if (deleted.length) await unnotify(tx, { actorId: userId, type: "like", postId: id });
      return r!;
    });
    return { data: { liked: false, likeCount: row.likeCount } };
  });

  // Revoice: share a voice with your followers as it is. Once per voice; undo with DELETE.
  app.post<{ Params: IdParams }>("/posts/:id/revoice", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const post = await loadPostForMember(ctx, userId, id);
    await requireCanAct(sql, userId, post.community_id, ctx.now());
    const row = await sql.begin(async (tx) => {
      const inserted = await tx`
        INSERT INTO posts (id, community_id, author_id, kind, revoice_of_id, body, created_at)
        VALUES (${newId()}, ${post.community_id}, ${userId}, 'revoice', ${id}, '', ${ctx.now()})
        ON CONFLICT (author_id, revoice_of_id) WHERE kind = 'revoice' AND deleted_at IS NULL DO NOTHING RETURNING id`;
      const [r] = await tx<{ revoiceCount: number }[]>`
        UPDATE posts SET revoice_count = revoice_count + ${inserted.length} WHERE id = ${id} RETURNING revoice_count AS "revoiceCount"`;
      if (inserted.length) {
        await notify(tx, { recipientId: post.author_id, actorId: userId, type: "revoice", communityId: post.community_id, postId: id, now: ctx.now() });
      }
      return r!;
    });
    return { data: { revoiced: true, revoiceCount: row.revoiceCount } };
  });

  app.delete<{ Params: IdParams }>("/posts/:id/revoice", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await loadPostForMember(ctx, userId, id);
    const row = await sql.begin(async (tx) => {
      const undone = await tx`
        UPDATE posts SET deleted_at = ${ctx.now()}
        WHERE author_id = ${userId} AND revoice_of_id = ${id} AND kind = 'revoice' AND deleted_at IS NULL RETURNING id`;
      const [r] = await tx<{ revoiceCount: number }[]>`
        UPDATE posts SET revoice_count = greatest(revoice_count - ${undone.length}, 0) WHERE id = ${id} RETURNING revoice_count AS "revoiceCount"`;
      if (undone.length) await unnotify(tx, { actorId: userId, type: "revoice", postId: id });
      return r!;
    });
    return { data: { revoiced: false, revoiceCount: row.revoiceCount } };
  });

  // Bookmarks are private: nobody is told, and only you see the list.
  app.post<{ Params: IdParams }>("/posts/:id/bookmark", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await loadPostForMember(ctx, userId, id);
    const [count] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM bookmarks WHERE user_id = ${userId}`;
    if (count!.n >= 1000) throw new ApiError(422, "validation_failed", "You can keep up to 1,000 bookmarks. Remove some first.");
    await sql`INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (${userId}, ${id}, ${ctx.now()}) ON CONFLICT DO NOTHING`;
    return { data: { bookmarked: true } };
  });

  app.delete<{ Params: IdParams }>("/posts/:id/bookmark", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await sql`DELETE FROM bookmarks WHERE user_id = ${userId} AND post_id = ${id}`;
    return { data: { bookmarked: false } };
  });

  // Your bookmarks, most recently saved first. The cursor is the last voice's id.
  app.get("/me/bookmarks", async (req) => {
    const userId = await ctx.requireUser(req);
    const { cursor, limit } = parse(cursorSchema, req.query);
    const rows = await sql<Row[]>`
      ${selectPosts(sql, userId)}
      JOIN bookmarks bm ON bm.post_id = p.id AND bm.user_id = ${userId}
      WHERE ${visible(sql)} AND ${notBlocked(sql, userId)}
        AND p.community_id IN (SELECT community_id FROM memberships WHERE user_id = ${userId} AND status = 'active')
        ${cursor ? sql`AND (bm.created_at, bm.post_id) < (SELECT created_at, post_id FROM bookmarks WHERE user_id = ${userId} AND post_id = ${cursor})` : sql``}
      ORDER BY bm.created_at DESC, bm.post_id DESC LIMIT ${limit + 1}`;
    return feedPage(sql, userId, ctx.now(), rows, limit);
  });
}
