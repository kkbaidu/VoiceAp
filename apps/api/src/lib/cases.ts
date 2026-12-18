import type { Queryable } from "../db/client.js";
import { newId } from "./ids.js";

/** The open case about a voice or person, made if there isn't one. It takes the highest severity it has been given. */
export async function openCase(tx: Queryable, c: { communityId: string; targetType: "post" | "user"; targetId: string; targetUserId: string; severity: number; now: Date }): Promise<string> {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO moderation_cases (id, community_id, target_type, target_id, target_user_id, severity, opened_at)
    VALUES (${newId()}, ${c.communityId}, ${c.targetType}, ${c.targetId}, ${c.targetUserId}, ${c.severity}, ${c.now})
    ON CONFLICT (community_id, target_type, target_id) WHERE status = 'open'
    DO UPDATE SET severity = GREATEST(moderation_cases.severity, EXCLUDED.severity)
    RETURNING id`;
  return row!.id;
}
