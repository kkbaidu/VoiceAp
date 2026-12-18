import type { Ladder } from "@voiceap/shared";
import type { Queryable } from "../db/client.js";

/** Strikes stop counting after this long (docs/08 §1.2). */
const STRIKE_MONTHS = 6;
export const strikesSince = (now: Date) => new Date(now.getTime() - STRIKE_MONTHS * 30 * 86_400_000);

/**
 * Where someone stands on the strike ladder for a case. Only strikes they already had when they posted the voice
 * count: otherwise several old voices reported together would take them from a first warning to a ban without a
 * chance to change. For a case about an account, it's when the case opened.
 */
export async function ladderFor(sql: Queryable, caseId: string, now: Date): Promise<Ladder> {
  const [l] = await sql<Ladder[]>`
    SELECT count(s.id) FILTER (WHERE s.starts_at < COALESCE(p.created_at, mc.opened_at))::int AS "strikes",
           count(s.id) FILTER (WHERE s.starts_at >= COALESCE(p.created_at, mc.opened_at))::int AS "laterStrikes",
           -- Someone who may be at risk needs help, not a penalty (docs/08 §2.4).
           (EXISTS (SELECT 1 FROM reports WHERE case_id = mc.id AND reason = 'self_harm')
            OR EXISTS (SELECT 1 FROM screening_flags WHERE case_id = mc.id AND reason = 'self_harm')) AS "helpFirst",
           EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = mc.target_user_id AND m.community_id = mc.community_id AND m.status = 'banned') AS "banned"
    FROM moderation_cases mc
    LEFT JOIN posts p ON mc.target_type = 'post' AND p.id = mc.target_id
    LEFT JOIN sanctions s ON s.user_id = mc.target_user_id AND s.community_id = mc.community_id
      AND s.kind IN ('warning','suspension') AND s.revoked_at IS NULL AND s.starts_at > ${strikesSince(now)}
    WHERE mc.id = ${caseId} GROUP BY mc.id`;
  return l!;
}
