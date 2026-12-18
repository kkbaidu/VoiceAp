import type { Queryable, Sql } from "../db/client.js";
import { newId } from "./ids.js";
import { notifyCase } from "./notify.js";

/** Moderators are alerted at once about cases this severe: someone may be in danger (ADR-0017). */
const ALERT_SEVERITY = 5;
const MIN = 60_000;
/** An urgent case should be decided within this (docs/08 §2). */
export const OVERDUE_MS = 60 * MIN;
/** After the first reminder, one this often, up to MAX_REMINDERS. */
const REMIND_EVERY_MS = 180 * MIN;
const MAX_REMINDERS = 5;
/** The app asks for an open case again every minute, so someone not seen for this long has left. */
export const LOOKING_MS = 3 * MIN;

/** The open case about a voice or person, made if there isn't one. It takes the highest severity it has been given. */
export async function openCase(tx: Queryable, c: { communityId: string; targetType: "post" | "user"; targetId: string; targetUserId: string; severity: number; reporterId?: string; now: Date }): Promise<string> {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO moderation_cases (id, community_id, target_type, target_id, target_user_id, severity, opened_at, urgent_at)
    VALUES (${newId()}, ${c.communityId}, ${c.targetType}, ${c.targetId}, ${c.targetUserId}, ${c.severity}, ${c.now}, ${c.severity >= ALERT_SEVERITY ? c.now : null})
    ON CONFLICT (community_id, target_type, target_id) WHERE status = 'open'
    DO UPDATE SET severity = GREATEST(moderation_cases.severity, EXCLUDED.severity),
                  urgent_at = COALESCE(moderation_cases.urgent_at, EXCLUDED.urgent_at)
    RETURNING id`;
  if (c.severity >= ALERT_SEVERITY) await notifyCase(tx, { caseId: row!.id, communityId: c.communityId, except: [c.targetUserId, ...(c.reporterId ? [c.reporterId] : [])], now: c.now });
  return row!.id;
}

/**
 * Alert moderators again about urgent cases nobody has decided, unless one of them is looking right now. The new
 * alert replaces the old one and also goes to whoever reported it. Returns how many cases it reminded them of.
 */
export async function remindOverdueCases(sql: Sql, now: Date): Promise<number> {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  return sql.begin(async (tx) => {
    const due = await tx<{ id: string; community_id: string; target_user_id: string }[]>`
      UPDATE moderation_cases SET reminded_at = ${now}, reminder_count = reminder_count + 1
      WHERE id IN (
        SELECT mc.id FROM moderation_cases mc
        WHERE mc.status = 'open' AND mc.urgent_at <= ${ago(OVERDUE_MS)} AND mc.reminder_count < ${MAX_REMINDERS}
          AND (mc.reminded_at IS NULL OR mc.reminded_at <= ${ago(REMIND_EVERY_MS)})
          AND NOT EXISTS (SELECT 1 FROM case_viewers v WHERE v.case_id = mc.id AND v.seen_at > ${ago(LOOKING_MS)})
        ORDER BY mc.urgent_at LIMIT 50 FOR UPDATE SKIP LOCKED)
      RETURNING id, community_id, target_user_id`;
    for (const c of due) {
      await tx`DELETE FROM notifications WHERE case_id = ${c.id}`;
      await notifyCase(tx, { caseId: c.id, communityId: c.community_id, except: [c.target_user_id], now });
    }
    return due.length;
  });
}
