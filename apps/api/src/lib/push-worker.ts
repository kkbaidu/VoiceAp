import type { Sql } from "../db/client.js";
import { notificationShown } from "./safety.js";
import type { PushMessage, PushSender } from "./push.js";

const BATCH = 200;
/** Older activity (say, after an outage) stays in the app's list but isn't worth a buzz. */
const MAX_AGE_MS = 3_600_000;
const QUIET_MS = 3_600_000;
const RECEIPT_AFTER_MS = 15 * 60_000;
const RECEIPT_KEEP_MS = 24 * 3_600_000;
/**
 * While an alert is unread, moderators get at most one buzz per slot, so nobody can flood their phones. Fixed
 * slots, because "none in the last 10 minutes" would let a steady stream keep them silent.
 */
const CASE_SLOT_SECONDS = 600;
const PREVIEW_LENGTH = 140;

type Type = "like" | "reply" | "follow" | "revoice" | "quote" | "mention" | "moderation" | "appeal" | "case";

interface Row {
  id: string; type: Type; token: string; actor: string | null; handle: string | null; community: string | null;
  post_id: string | null; case_id: string | null; reminder: boolean; body: string | null; media_count: number | null; previews: boolean; badge: number;
}

const SOCIAL: Partial<Record<Type, string>> = {
  like: "liked your voice", reply: "replied to you", follow: "followed you",
  revoice: "revoiced your voice", quote: "quoted your voice", mention: "mentioned you",
};

function message(r: Row): PushMessage {
  const base = { to: r.token, badge: r.badge, sound: "default", channelId: "default" } as const;
  const data: Record<string, string> = { type: r.type };
  if (r.type === "moderation" || r.type === "appeal") {
    // Never say what it's about: other people may see the lock screen.
    return { ...base, data, title: `Notice from ${r.community ?? "VoiceAp"} moderators`,
      body: r.type === "appeal" ? "Your appeal has been reviewed. Open VoiceAp to see the result." : "Open VoiceAp to read it." };
  }
  if (r.type === "case") {
    data.caseId = r.case_id!;
    return { ...base, data, priority: "high", title: `${r.reminder ? "Overdue" : "Urgent"} ${r.community ?? "VoiceAp"} case`,
      body: r.reminder ? "Nobody has decided it yet. Open VoiceAp to review it." : "Open VoiceAp to review it." };
  }
  if (r.type === "follow") data.handle = r.handle!;
  else if (r.post_id) data.postId = r.post_id;
  const text = r.body ? (r.body.length > PREVIEW_LENGTH ? `${[...r.body].slice(0, PREVIEW_LENGTH - 1).join("")}…` : r.body)
    : r.media_count ? (r.media_count === 1 ? "Photo" : `${r.media_count} photos`) : "";
  return { ...base, data, title: `${r.actor} ${SOCIAL[r.type]}`, ...(r.previews && text ? { body: text } : {}) };
}

/**
 * Push new notifications to their recipients' phones. Rows are marked before sending, so a crash can lose a
 * push but never repeats one; several servers can run this together. Returns how many pushes were accepted.
 */
export async function sendPushes(sql: Sql, push: PushSender, now: Date): Promise<number> {
  const claimed = await sql<{ id: string }[]>`
    UPDATE notifications SET pushed_at = ${now}
    WHERE id IN (SELECT id FROM notifications WHERE pushed_at IS NULL ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
    RETURNING id`;
  if (!claimed.length) return 0;

  const recipient = sql`n.recipient_id`;
  const rows = await sql<Row[]>`
    SELECT n.id, n.type, d.push_token AS token, pr.display_name AS actor, pr.handle, c.short_name AS community,
           n.post_id, n.case_id, COALESCE(mc.reminder_count > 0, false) AS reminder, p.body, p.media_count, COALESCE(np.previews, true) AS previews,
           (SELECT count(*)::int FROM notifications n2 WHERE n2.recipient_id = n.recipient_id AND n2.read_at IS NULL) AS badge
    FROM notifications n
    JOIN users u ON u.id = n.recipient_id AND u.status = 'active'
    JOIN devices d ON d.user_id = n.recipient_id
    JOIN sessions s ON s.id = d.session_id AND s.revoked_at IS NULL AND s.expires_at > ${now}
    LEFT JOIN notification_prefs np ON np.user_id = n.recipient_id
    LEFT JOIN profiles pr ON pr.user_id = n.actor_id
    LEFT JOIN posts p ON p.id = n.post_id
    LEFT JOIN moderation_cases mc ON mc.id = n.case_id
    LEFT JOIN communities c ON c.id = n.community_id
    WHERE n.id IN ${sql(claimed.map((c) => c.id))}
      AND n.read_at IS NULL AND n.created_at > ${new Date(now.getTime() - MAX_AGE_MS)}
      AND ${notificationShown(sql, recipient, now)}
      AND COALESCE(CASE n.type WHEN 'reply' THEN np.replies WHEN 'mention' THEN np.mentions WHEN 'quote' THEN np.quotes
                               WHEN 'revoice' THEN np.revoices WHEN 'like' THEN np.likes WHEN 'follow' THEN np.follows END, true)
      -- A popular voice buzzes once for likes and once for revoices, not for every one of them.
      AND (n.type NOT IN ('like','revoice') OR NOT EXISTS (
            SELECT 1 FROM notifications e WHERE e.post_id = n.post_id AND e.type = n.type AND e.recipient_id = n.recipient_id
              AND e.id < n.id AND e.created_at > n.created_at - make_interval(secs => ${QUIET_MS / 1000})))
      AND (n.type <> 'case' OR NOT EXISTS (
            SELECT 1 FROM notifications e WHERE e.type = 'case' AND e.recipient_id = n.recipient_id AND e.community_id = n.community_id
              AND e.read_at IS NULL AND e.id < n.id
              AND floor(extract(epoch FROM e.created_at) / ${CASE_SLOT_SECONDS}) = floor(extract(epoch FROM n.created_at) / ${CASE_SLOT_SECONDS})))
    ORDER BY n.id`;
  if (!rows.length) return 0;

  const results = await push.send(rows.map(message));
  const gone = rows.filter((_, i) => results[i]?.status === "gone").map((r) => r.token);
  if (gone.length) await sql`DELETE FROM devices WHERE push_token IN ${sql(gone)}`;
  const receipts = results.flatMap((r, i) => (r.status === "ok" ? [{ id: r.receiptId, push_token: rows[i]!.token, sent_at: now }] : []));
  if (receipts.length) await sql`INSERT INTO push_receipts ${sql(receipts)} ON CONFLICT DO NOTHING`;
  const failed = results.filter((r) => r.status === "error");
  if (failed.length) throw new Error(`${failed.length} of ${rows.length} pushes failed: ${[...new Set(failed.map((f) => f.reason))].join(", ")}`);
  return receipts.length;
}

/** Collect delivery results (ready after about 15 minutes) and forget phones that no longer have the app. */
export async function checkPushReceipts(sql: Sql, push: PushSender, now: Date): Promise<void> {
  await sql`DELETE FROM push_receipts WHERE sent_at < ${new Date(now.getTime() - RECEIPT_KEEP_MS)}`;
  const due = await sql<{ id: string; push_token: string; sent_at: Date }[]>`
    SELECT id, push_token, sent_at FROM push_receipts WHERE sent_at < ${new Date(now.getTime() - RECEIPT_AFTER_MS)} ORDER BY sent_at LIMIT 1000`;
  if (!due.length) return;
  const results = await push.receipts(due.map((d) => d.id));
  for (const d of due) {
    // Unless the phone has registered again since.
    if (results.get(d.id) === "gone") await sql`DELETE FROM devices WHERE push_token = ${d.push_token} AND updated_at <= ${d.sent_at}`;
  }
  const done = due.filter((d) => results.has(d.id)).map((d) => d.id);
  if (done.length) await sql`DELETE FROM push_receipts WHERE id IN ${sql(done)}`;
}

/** Run `job` again and again, waiting `ms` between runs so they never overlap. Returns a stop function. */
export function every(ms: number, job: () => Promise<unknown>, onError: (e: unknown) => void): () => Promise<void> {
  let stopped = false;
  let wake = () => {};
  const loop = (async () => {
    while (!stopped) {
      await job().catch(onError);
      if (!stopped) await new Promise<void>((r) => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; });
    }
  })();
  return async () => { stopped = true; wake(); await loop; };
}
