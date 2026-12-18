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

/** Remove a like/follow notification when the action is undone. */
export async function unnotify(sql: Queryable, n: { actorId: string; type: "like" | "follow" | "revoice"; postId?: string; recipientId?: string }): Promise<void> {
  if (n.type === "like" || n.type === "revoice") {
    await sql`DELETE FROM notifications WHERE type = ${n.type} AND actor_id = ${n.actorId} AND post_id = ${n.postId!}`;
  } else {
    await sql`DELETE FROM notifications WHERE type = 'follow' AND actor_id = ${n.actorId} AND recipient_id = ${n.recipientId!}`;
  }
}
