import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Ctx } from "../app.js";
import { parse } from "../lib/validate.js";
import { cursorSchema, page } from "./posts.js";

export function notificationRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  app.get("/notifications", async (req) => {
    const userId = await ctx.requireUser(req);
    const { cursor, limit } = parse(cursorSchema, req.query);
    // Only notifications about content the user can still see: deleted or hidden voices drop out,
    // and so do voices in communities they're no longer an active member of.
    const rows = await sql<{ id: string }[]>`
      SELECT n.id, n.type, n.read_at IS NOT NULL AS read, n.created_at AS "createdAt",
             json_build_object('id', pr.user_id, 'handle', pr.handle, 'displayName', pr.display_name, 'avatarUrl', pr.avatar_url) AS actor,
             CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object('id', p.id, 'body', left(p.body, 140), 'replyToId', p.reply_to_id) END AS post,
             c.slug AS "communitySlug"
      FROM notifications n
      JOIN profiles pr ON pr.user_id = n.actor_id
      JOIN users au ON au.id = n.actor_id AND au.status = 'active'
      LEFT JOIN posts p ON p.id = n.post_id
      LEFT JOIN communities c ON c.id = n.community_id
      WHERE n.recipient_id = ${userId}
        ${cursor ? sql`AND n.id < ${cursor}` : sql``}
        AND (n.post_id IS NULL OR (p.deleted_at IS NULL AND p.moderation_state = 'visible'
             AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = ${userId} AND m.community_id = p.community_id
                         AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > ${ctx.now()}))))
      ORDER BY n.id DESC LIMIT ${limit + 1}`;
    return page(rows, limit);
  });

  app.get("/notifications/unread-count", async (req) => {
    const userId = await ctx.requireUser(req);
    const [r] = await sql<{ count: number }[]>`
      SELECT count(*)::int AS count FROM notifications WHERE recipient_id = ${userId} AND read_at IS NULL`;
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
