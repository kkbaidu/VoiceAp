import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createPostSchema, extractHashtagsWithDisplay, paginationSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import type { Sql } from "../db/client.js";
import { notFound } from "../lib/errors.js";
import { parse } from "../lib/validate.js";
import { newId } from "../lib/ids.js";
import { requireMember } from "../lib/membership.js";
import { notify, unnotify } from "../lib/notify.js";
import { feedFilters, isBlockedEitherWay, notBlocked, requireCanAct } from "../lib/safety.js";

type Params = { slug: string };
type IdParams = { id: string };
const idParams = z.object({ id: z.uuid("Not a valid id") });
export const cursorSchema = paginationSchema.extend({ cursor: z.uuid().optional() });

/** Columns every post response needs; viewer state is computed for `viewer`. */
export function selectPosts(sql: Sql, viewer: string) {
  return sql`
    SELECT p.id, p.kind, p.body, p.reply_to_id AS "replyToId", p.root_id AS "rootId",
           p.like_count AS "likeCount", p.reply_count AS "replyCount", p.created_at AS "createdAt",
           c.slug AS "communitySlug",
           json_build_object('id', pr.user_id, 'handle', pr.handle, 'displayName', pr.display_name,
                             'avatarUrl', pr.avatar_url, 'affiliation', m.affiliation) AS author,
           EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ${viewer}) AS "likedByViewer"
    FROM posts p
    JOIN communities c ON c.id = p.community_id
    JOIN profiles pr ON pr.user_id = p.author_id
    LEFT JOIN memberships m ON m.user_id = p.author_id AND m.community_id = p.community_id`;
}

export const visible = (sql: Sql) => sql`p.deleted_at IS NULL AND p.moderation_state = 'visible'`;

export function page<T extends { id: string }>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  return { data: items, nextCursor: rows.length > limit ? items[items.length - 1]!.id : null };
}

/** Load a post the viewer may see (they must be a member of the post's community). */
async function loadPostForMember(ctx: Ctx, viewer: string, postId: string) {
  const [p] = await ctx.sql<{ id: string; slug: string; author_id: string; root_id: string | null; community_id: string }[]>`
    SELECT p.id, c.slug, p.author_id, p.root_id, p.community_id FROM posts p JOIN communities c ON c.id = p.community_id
    WHERE p.id = ${postId} AND p.deleted_at IS NULL AND p.moderation_state IN ('visible','limited')`;
  if (!p) throw notFound("That voice");
  try {
    await requireMember(ctx.sql, viewer, p.slug, ctx.now());
  } catch {
    throw notFound("That voice"); // don't reveal posts in communities you're not in
  }
  if (await isBlockedEitherWay(ctx.sql, viewer, p.author_id)) throw notFound("That voice");
  return p;
}

export function postRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  app.post<{ Params: Params }>("/communities/:slug/posts", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const input = parse(createPostSchema, req.body);
    const community = await requireMember(sql, userId, req.params.slug, ctx.now(), { mustAcceptRules: true });
    await requireCanAct(sql, userId, community.id, ctx.now(), { posting: true });

    const id = newId();
    let replyNotice: { recipientId: string } | null = null;
    await sql.begin(async (tx) => {
      let rootId: string | null = null;
      if (input.replyToId) {
        const [parent] = await tx<{ id: string; root_id: string | null; author_id: string }[]>`
          SELECT id, root_id, author_id FROM posts WHERE id = ${input.replyToId} AND community_id = ${community.id}
            AND deleted_at IS NULL AND moderation_state = 'visible' FOR UPDATE`;
        if (!parent || (await isBlockedEitherWay(tx, userId, parent.author_id))) throw notFound("The voice you're replying to");
        rootId = parent.root_id ?? parent.id;
        await tx`UPDATE posts SET reply_count = reply_count + 1 WHERE id = ${parent.id}`;
        replyNotice = { recipientId: parent.author_id };
      }
      await tx`
        INSERT INTO posts (id, community_id, author_id, kind, reply_to_id, root_id, body, created_at)
        VALUES (${id}, ${community.id}, ${userId}, ${input.replyToId ? "reply" : "original"},
                ${input.replyToId ?? null}, ${rootId}, ${input.body}, ${ctx.now()})`;
      for (const { tag, display } of extractHashtagsWithDisplay(input.body)) {
        const [h] = await tx<{ id: string }[]>`
          INSERT INTO hashtags (id, community_id, tag, display) VALUES (${newId()}, ${community.id}, ${tag}, ${display})
          ON CONFLICT (community_id, tag) DO UPDATE SET tag = hashtags.tag RETURNING id`;
        await tx`INSERT INTO post_hashtags (post_id, hashtag_id) VALUES (${id}, ${h!.id}) ON CONFLICT DO NOTHING`;
      }
      if (replyNotice) {
        await notify(tx, { recipientId: replyNotice.recipientId, actorId: userId, type: "reply", communityId: community.id, postId: id, now: ctx.now() });
      }
    });
    const [post] = await sql`${selectPosts(sql, userId)} WHERE p.id = ${id}`;
    return reply.status(201).send({ data: post });
  });

  // Everything posted in the community, newest first. ("For you" ranking comes later: docs/07.)
  app.get<{ Params: Params }>("/communities/:slug/timeline/latest", async (req) => {
    const userId = await ctx.requireUser(req);
    const { cursor, limit } = parse(cursorSchema, req.query);
    const community = await requireMember(sql, userId, req.params.slug, ctx.now());
    const rows = await sql<{ id: string }[]>`
      ${selectPosts(sql, userId)}
      WHERE p.community_id = ${community.id} AND p.kind = 'original' AND ${visible(sql)}
        AND ${feedFilters(sql, userId, ctx.now())}
        ${cursor ? sql`AND p.id < ${cursor}` : sql``}
      ORDER BY p.id DESC LIMIT ${limit + 1}`;
    return page(rows, limit);
  });

  // People you follow, in this community only.
  app.get<{ Params: Params }>("/communities/:slug/timeline/following", async (req) => {
    const userId = await ctx.requireUser(req);
    const { cursor, limit } = parse(cursorSchema, req.query);
    const community = await requireMember(sql, userId, req.params.slug, ctx.now());
    const rows = await sql<{ id: string }[]>`
      ${selectPosts(sql, userId)}
      WHERE p.community_id = ${community.id} AND ${visible(sql)}
        AND (p.author_id = ${userId} OR p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = ${userId}))
        AND ${feedFilters(sql, userId, ctx.now())}
        ${cursor ? sql`AND p.id < ${cursor}` : sql``}
      ORDER BY p.id DESC LIMIT ${limit + 1}`;
    return page(rows, limit);
  });

  app.get<{ Params: IdParams }>("/posts/:id", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await loadPostForMember(ctx, userId, id);
    const [post] = await sql`${selectPosts(sql, userId)} WHERE p.id = ${id}`;
    return { data: post };
  });

  // The post plus its replies, oldest first.
  app.get<{ Params: IdParams }>("/posts/:id/thread", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const { cursor, limit } = parse(cursorSchema, req.query);
    await loadPostForMember(ctx, userId, id);
    const rows = await sql<{ id: string }[]>`
      ${selectPosts(sql, userId)}
      WHERE p.reply_to_id = ${id} AND ${visible(sql)} AND ${notBlocked(sql, userId)} ${cursor ? sql`AND p.id > ${cursor}` : sql``}
      ORDER BY p.id ASC LIMIT ${limit + 1}`;
    const [post] = await sql`${selectPosts(sql, userId)} WHERE p.id = ${id}`;
    return { data: { post, replies: page(rows, limit) } };
  });

  app.delete<{ Params: IdParams }>("/posts/:id", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const deleted = await sql`
      UPDATE posts SET deleted_at = ${ctx.now()} WHERE id = ${id} AND author_id = ${userId} AND deleted_at IS NULL RETURNING id`;
    if (deleted.length === 0) throw notFound("That voice");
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
}

