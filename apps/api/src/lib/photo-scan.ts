import sharp from "sharp";
import type { MediaPurpose, ScreenReason } from "@voiceap/shared";
import type { Sql } from "../db/client.js";
import { filePath } from "./files.js";
import { addFlags } from "./screening.js";
import type { Storage } from "./storage.js";

export interface PhotoScanner {
  /** What a photo seems to show; empty if nothing. Throws if it couldn't be checked. */
  scan(jpeg: Buffer): Promise<ScreenReason[]>;
}
export interface ScanDeps { sql: Sql; storage: Storage; scanner: PhotoScanner }

const BATCH = 5;
const MIN = 60_000;
/** A photo that couldn't be checked is tried again after 1, 2, 4… minutes, then every hour, until it is. */
const retryMs = (attempts: number) => Math.min(MIN * 2 ** attempts, 60 * MIN);
const SHOWS: Partial<Record<ScreenReason, string>> = { sexual: "nudity or sexual content", graphic: "violence or injuries", self_harm: "self-harm" };

/**
 * Check photos on voices and profiles soon after they're used, and ask moderators to look at the ones that need it.
 * Nothing is hidden or punished (ADR-0024). Photos in an open child safety case are never sent: passing those on can
 * be a crime. Claiming a photo moves its next try on, so two servers don't check it together.
 */
export async function scanPhotos(d: ScanDeps, now: Date): Promise<number> {
  const due = await d.sql<{ id: string; key: string; purpose: MediaPurpose; attempts: number }[]>`
    UPDATE media SET scan_attempts = LEAST(scan_attempts + 1, 100), scan_after = ${new Date(now.getTime() + MIN)}
    WHERE id IN (
      SELECT me.id FROM media me WHERE me.scanned_at IS NULL AND me.attached_at IS NOT NULL AND me.scan_after <= ${now}
        AND (EXISTS (SELECT 1 FROM profiles pr WHERE me.id IN (pr.avatar_media_id, pr.banner_media_id))
             OR EXISTS (SELECT 1 FROM post_media pm JOIN posts p ON p.id = pm.post_id
                        WHERE pm.media_id = me.id AND p.deleted_at IS NULL AND p.moderation_state <> 'removed'))
        AND NOT EXISTS (
          SELECT 1 FROM moderation_cases mc LEFT JOIN post_media pm ON pm.media_id = me.id
          WHERE mc.status = 'open' AND (mc.target_id = pm.post_id OR (me.purpose <> 'post' AND mc.target_id = me.uploader_id))
            AND (EXISTS (SELECT 1 FROM reports r WHERE r.case_id = mc.id AND r.reason = 'child_safety')
                 OR EXISTS (SELECT 1 FROM screening_flags sf WHERE sf.case_id = mc.id AND sf.reason = 'child_safety')))
      ORDER BY me.scan_after, me.attached_at LIMIT ${BATCH} FOR UPDATE OF me SKIP LOCKED)
    RETURNING id, key, purpose, scan_attempts AS attempts`;
  const problems: unknown[] = [];
  await Promise.all(due.map(async (m) => {
    try {
      const file = await d.storage.get(filePath(m.key, m.purpose === "post" ? "feed" : m.purpose));
      if (!file) throw new Error("A photo in use has no file");
      await record(d.sql, m, await d.scanner.scan(await sharp(file).flatten({ background: "#fff" }).jpeg({ quality: 80 }).toBuffer()), now);
    } catch (e) {
      problems.push(e);
      await d.sql`UPDATE media SET scan_after = ${new Date(now.getTime() + retryMs(m.attempts - 1))} WHERE id = ${m.id}`;
    }
  }));
  if (problems.length) throw problems[0];
  return due.length;
}

/** Note that a photo has been checked, and open a case if something was found and the photo is still in use. */
async function record(sql: Sql, m: { id: string; purpose: MediaPurpose }, reasons: ScreenReason[], now: Date) {
  await sql.begin(async (tx) => {
    const [still] = await tx`UPDATE media SET scanned_at = ${now} WHERE id = ${m.id} AND scanned_at IS NULL RETURNING 1`;
    if (!still || !reasons.length) return;
    if (m.purpose === "post") {
      const [p] = await tx<{ id: string; author_id: string; community_id: string; position: number; media_count: number }[]>`
        SELECT p.id, p.author_id, p.community_id, pm.position, p.media_count FROM post_media pm JOIN posts p ON p.id = pm.post_id
        WHERE pm.media_id = ${m.id} AND p.deleted_at IS NULL AND p.moderation_state <> 'removed'`;
      if (!p) return;
      const which = p.media_count > 1 ? `Photo ${p.position + 1}` : "The photo";
      await addFlags(tx, { communityId: p.community_id, targetType: "post", targetId: p.id, targetUserId: p.author_id, now }, found(which, reasons));
      return;
    }
    // A profile is seen in every community its owner belongs to, so each one's moderators decide.
    const where = await tx<{ user_id: string; community_id: string }[]>`
      SELECT mb.user_id, mb.community_id FROM profiles pr JOIN memberships mb ON mb.user_id = pr.user_id AND mb.status = 'active'
      WHERE ${m.id} IN (pr.avatar_media_id, pr.banner_media_id)`;
    for (const w of where) {
      await addFlags(tx, { communityId: w.community_id, targetType: "user", targetId: w.user_id, targetUserId: w.user_id, now },
        found(m.purpose === "avatar" ? "The profile photo" : "The banner", reasons));
    }
  });
}
const found = (which: string, reasons: ScreenReason[]) => new Map(reasons.map((r) => [r, `${which} may show ${SHOWS[r] ?? "something to check"}.`]));
