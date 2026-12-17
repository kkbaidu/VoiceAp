import type { Queryable } from "../db/client.js";
import { newId } from "./ids.js";


interface NotifyInput {
  recipientId: string;
  actorId: string;
  type: "like" | "reply" | "follow";
  communityId?: string | null;
  postId?: string | null;
  now: Date;
}

/** Record a notification. Never notifies people about their own actions. */
export async function notify(sql: Queryable, n: NotifyInput): Promise<void> {
  if (n.recipientId === n.actorId) return;
  await sql`
    INSERT INTO notifications (id, recipient_id, actor_id, community_id, post_id, type, created_at)
    VALUES (${newId()}, ${n.recipientId}, ${n.actorId}, ${n.communityId ?? null}, ${n.postId ?? null}, ${n.type}, ${n.now})
    ON CONFLICT DO NOTHING`;
}

/** Remove a like/follow notification when the action is undone. */
export async function unnotify(sql: Queryable, n: { actorId: string; type: "like" | "follow"; postId?: string; recipientId?: string }): Promise<void> {
  if (n.type === "like") {
    await sql`DELETE FROM notifications WHERE type = 'like' AND actor_id = ${n.actorId} AND post_id = ${n.postId!}`;
  } else {
    await sql`DELETE FROM notifications WHERE type = 'follow' AND actor_id = ${n.actorId} AND recipient_id = ${n.recipientId!}`;
  }
}
