import type { Queryable } from "../db/client.js";
import { newId } from "./ids.js";


interface NotifyInput {
  recipientId: string;
  actorId: string;
  type: "like" | "reply" | "follow" | "revoice" | "quote" | "mention";
  communityId?: string | null;
  postId?: string | null;
  now: Date;
}

/** Record a notification. Never notifies people about their own actions, or across a block. */
export async function notify(sql: Queryable, n: NotifyInput): Promise<void> {
  if (n.recipientId === n.actorId) return;
  await sql`
    INSERT INTO notifications (id, recipient_id, actor_id, community_id, post_id, type, created_at)
    SELECT ${newId()}, ${n.recipientId}, ${n.actorId}, ${n.communityId ?? null}, ${n.postId ?? null}, ${n.type}, ${n.now}
    WHERE NOT EXISTS (SELECT 1 FROM blocks WHERE (blocker_id = ${n.recipientId} AND blocked_id = ${n.actorId})
                                             OR (blocker_id = ${n.actorId} AND blocked_id = ${n.recipientId}))
    ON CONFLICT DO NOTHING`;
}

/** Tell someone their appeal was decided. The notice links to the original decision. */
export async function notifyAppeal(sql: Queryable, n: { recipientId: string; communityId: string; actionId: string; now: Date }) {
  await sql`
    INSERT INTO notifications (id, recipient_id, actor_id, community_id, post_id, type, action_id, created_at)
    VALUES (${newId()}, ${n.recipientId}, NULL, ${n.communityId}, NULL, 'appeal', ${n.actionId}, ${n.now})`;
}

/** Tell someone about a moderation decision on their voice or account. No actor: moderators stay anonymous. */
export async function notifyModeration(sql: Queryable, n: { recipientId: string; communityId: string; postId: string | null; actionId: string; now: Date }) {
  await sql`
    INSERT INTO notifications (id, recipient_id, actor_id, community_id, post_id, type, action_id, created_at)
    VALUES (${newId()}, ${n.recipientId}, NULL, ${n.communityId}, ${n.postId}, 'moderation', ${n.actionId}, ${n.now})`;
}

/** Alert a community's moderators to an urgent case, once each. Never the person it's about. */
export async function notifyCase(sql: Queryable, n: { caseId: string; communityId: string; except: string[]; now: Date }) {
  const moderators = await sql<{ user_id: string }[]>`
    SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id AND u.status = 'active'
    WHERE m.community_id = ${n.communityId} AND m.role IN ('moderator','admin') AND m.status = 'active'
      AND (m.expires_at IS NULL OR m.expires_at > ${n.now}) AND NOT (m.user_id = ANY(${n.except}::uuid[]))`;
  if (!moderators.length) return;
  const rows = moderators.map((m) => ({ id: newId(), recipient_id: m.user_id, community_id: n.communityId, type: "case", case_id: n.caseId, created_at: n.now }));
  await sql`INSERT INTO notifications ${sql(rows)} ON CONFLICT DO NOTHING`;
}

/** Remove a like/follow notification when the action is undone. */
export async function unnotify(sql: Queryable, n: { actorId: string; type: "like" | "follow" | "revoice"; postId?: string; recipientId?: string }): Promise<void> {
  if (n.type === "like" || n.type === "revoice") {
    await sql`DELETE FROM notifications WHERE type = ${n.type} AND actor_id = ${n.actorId} AND post_id = ${n.postId!}`;
  } else {
    await sql`DELETE FROM notifications WHERE type = 'follow' AND actor_id = ${n.actorId} AND recipient_id = ${n.recipientId!}`;
  }
}
