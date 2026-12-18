import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { APPEAL_WINDOW_DAYS } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { parse } from "../lib/validate.js";
import { notBlocked, notMutedAuthor } from "../lib/safety.js";
import { cursorSchema, page } from "./posts.js";

export function notificationRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  /**
   * What the recipient should see: nothing from people they blocked/muted (or who blocked them),
   * and nothing about voices that are gone or in communities they've left.
   * Moderation notices have no actor and always show, even about removed voices.
   */
  const shown = (userId: string) => sql`
    n.recipient_id = ${userId}
    AND (n.actor_id IS NULL OR (${notBlocked(sql, userId, sql`n.actor_id`)} AND ${notMutedAuthor(sql, userId, ctx.now(), sql`n.actor_id`)}))
    AND (n.type IN ('moderation','appeal') OR n.post_id IS NULL OR EXISTS (
          SELECT 1 FROM posts p JOIN memberships m ON m.community_id = p.community_id
          WHERE p.id = n.post_id AND p.deleted_at IS NULL AND p.moderation_state = 'visible'
            AND m.user_id = ${userId} AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > ${ctx.now()})))`;

  app.get("/notifications", async (req) => {
    const userId = await ctx.requireUser(req);
    const { cursor, limit, filter } = parse(cursorSchema.extend({ filter: z.enum(["all", "mentions"]).default("all") }), req.query);
    const rows = await sql<{ id: string }[]>`
      SELECT n.id, n.type, n.read_at IS NOT NULL AS read, n.created_at AS "createdAt",
             CASE WHEN pr.user_id IS NULL THEN NULL
                  ELSE json_build_object('id', pr.user_id, 'handle', pr.handle, 'displayName', pr.display_name, 'avatarUrl', pr.avatar_url) END AS actor,
             CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object('id', p.id, 'body', left(p.body, 140), 'mediaCount', p.media_count, 'replyToId', p.reply_to_id) END AS post,
             CASE WHEN a.id IS NULL THEN NULL ELSE json_build_object(
               'actionId', a.id, 'action', a.action, 'message', a.user_message, 'removedPhotos', a.removed_photos,
               'about', (SELECT mc.target_type FROM moderation_cases mc WHERE mc.id = a.case_id),
               'rule', CASE WHEN r.id IS NULL THEN NULL ELSE json_build_object('position', r.position, 'title', r.title) END,
               'endsAt', (SELECT s.ends_at FROM sanctions s WHERE s.action_id = a.id AND s.kind = 'suspension' LIMIT 1),
               'appealUntil', a.created_at + make_interval(days => ${APPEAL_WINDOW_DAYS}),
               'canAppeal', ap.id IS NULL AND a.created_at + make_interval(days => ${APPEAL_WINDOW_DAYS}) > ${ctx.now()},
               'appeal', CASE WHEN ap.id IS NULL THEN NULL ELSE json_build_object(
                           'id', ap.id, 'status', ap.status, 'message', ap.user_message, 'decidedAt', ap.decided_at) END) END AS moderation,
             c.slug AS "communitySlug"
      FROM notifications n
      LEFT JOIN profiles pr ON pr.user_id = n.actor_id
      LEFT JOIN posts p ON p.id = n.post_id
      LEFT JOIN moderation_actions a ON a.id = n.action_id
      LEFT JOIN community_rules r ON r.id = a.rule_id
      LEFT JOIN appeals ap ON ap.action_id = a.id
      LEFT JOIN communities c ON c.id = n.community_id
      WHERE ${shown(userId)}
        AND (n.actor_id IS NULL OR EXISTS (SELECT 1 FROM users au WHERE au.id = n.actor_id AND au.status = 'active'))
        ${filter === "mentions" ? sql`AND n.type IN ('mention','reply','quote')` : sql``}
        ${cursor ? sql`AND n.id < ${cursor}` : sql``}
      ORDER BY n.id DESC LIMIT ${limit + 1}`;
    return page(rows, limit);
  });

  app.get("/notifications/unread-count", async (req) => {
    const userId = await ctx.requireUser(req);
    const [r] = await sql<{ count: number }[]>`
      SELECT count(*)::int AS count FROM notifications n WHERE ${shown(userId)} AND n.read_at IS NULL`;
    return { data: { count: r!.count } };
  });

  // Mark everything read, or everything up to (and including) a given notification id.
  app.post("/notifications/read", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { upToId } = parse(z.object({ upToId: z.uuid().optional() }), req.body ?? {});
    await sql`
      UPDATE notifications SET read_at = ${ctx.now()}
      WHERE recipient_id = ${userId} AND read_at IS NULL ${upToId ? sql`AND id <= ${upToId}` : sql``}`;
    return reply.status(204).send();
  });
}
