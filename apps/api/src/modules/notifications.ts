import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { APPEAL_WINDOW_DAYS, registerDeviceSchema, updateNotificationPrefsSchema, type NotificationPrefs } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { parse } from "../lib/validate.js";
import { notificationShown } from "../lib/safety.js";
import { cursorSchema, page } from "./posts.js";

const MAX_DEVICES = 10;

export function notificationRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  const shown = (userId: string) => sql`n.recipient_id = ${userId} AND ${notificationShown(sql, userId, ctx.now())}`;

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
             CASE WHEN n.case_id IS NULL THEN NULL ELSE json_build_object('id', n.case_id,
               'overdue', (SELECT mc.reminder_count > 0 FROM moderation_cases mc WHERE mc.id = n.case_id), 'reasons', (
               SELECT json_agg(x.reason ORDER BY x.reason) FROM (SELECT reason FROM reports WHERE case_id = n.case_id
                                                                 UNION SELECT reason FROM screening_flags WHERE case_id = n.case_id) x)) END AS "case",
             c.slug AS "communitySlug"
      FROM notifications n
      LEFT JOIN profiles pr ON pr.user_id = n.actor_id
      LEFT JOIN posts p ON p.id = n.post_id
      LEFT JOIN moderation_actions a ON a.id = n.action_id
      LEFT JOIN community_rules r ON r.id = a.rule_id
      LEFT JOIN appeals ap ON ap.action_id = a.id
      LEFT JOIN communities c ON c.id = n.community_id
      WHERE ${shown(userId)}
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

  // The app calls this each time it opens. A phone belongs to whoever signed in on it last.
  app.post("/me/devices", async (req, reply) => {
    const { userId, sessionId } = await ctx.requireSession(req);
    const { pushToken, platform } = parse(registerDeviceSchema, req.body);
    await sql`
      INSERT INTO devices (push_token, user_id, session_id, platform, created_at, updated_at)
      VALUES (${pushToken}, ${userId}, ${sessionId}, ${platform}, ${ctx.now()}, ${ctx.now()})
      ON CONFLICT (push_token) DO UPDATE SET user_id = EXCLUDED.user_id, session_id = EXCLUDED.session_id,
        platform = EXCLUDED.platform, updated_at = EXCLUDED.updated_at`;
    await sql`
      DELETE FROM devices WHERE user_id = ${userId} AND push_token NOT IN (
        SELECT push_token FROM devices WHERE user_id = ${userId} ORDER BY updated_at DESC, push_token LIMIT ${MAX_DEVICES})`;
    return reply.status(204).send();
  });

  async function prefs(userId: string): Promise<NotificationPrefs> {
    const [row] = await sql<NotificationPrefs[]>`
      SELECT replies, mentions, quotes, revoices, likes, follows, previews FROM notification_prefs WHERE user_id = ${userId}`;
    return row ?? { replies: true, mentions: true, quotes: true, revoices: true, likes: true, follows: true, previews: true };
  }

  app.get("/me/notification-prefs", async (req) => ({ data: await prefs(await ctx.requireUser(req)) }));

  app.patch("/me/notification-prefs", async (req) => {
    const userId = await ctx.requireUser(req);
    const changes = parse(updateNotificationPrefsSchema, req.body);
    const set = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
    await sql`
      INSERT INTO notification_prefs ${sql({ user_id: userId, ...set })}
      ON CONFLICT (user_id) DO UPDATE SET ${sql(set)}`;
    return { data: await prefs(userId) };
  });
}
