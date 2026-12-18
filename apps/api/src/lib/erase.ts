import { APPEAL_WINDOW_DAYS, DELETED_VOICE_DAYS, type MediaPurpose } from "@voiceap/shared";
import type { Sql } from "../db/client.js";
import { removeFiles } from "./media.js";
import type { Storage } from "./storage.js";

const DAY = 86_400_000;
const BATCH = 500;

/**
 * Erase voices for good, with their photos, once they've been deleted for a while. Replies and quotes by other
 * people stay. Waits while a report on the voice is open or a decision about it can still be appealed.
 * Voices that went with a closed account are left to eraseClosedAccounts, since the account can come back.
 */
export async function eraseDeletedVoices(sql: Sql, storage: Storage, now: Date): Promise<number> {
  let erased = 0;
  for (;;) {
    const { count, files } = await sql.begin(async (tx) => {
      const due = await tx<{ id: string }[]>`
        SELECT p.id FROM posts p JOIN users u ON u.id = p.author_id
        WHERE p.deleted_at <= ${new Date(now.getTime() - DELETED_VOICE_DAYS * DAY)}
          AND NOT (u.status = 'deleted' AND u.deleted_at = p.deleted_at)
          AND NOT EXISTS (
            SELECT 1 FROM moderation_cases mc
            LEFT JOIN moderation_actions a ON a.case_id = mc.id LEFT JOIN appeals ap ON ap.action_id = a.id
            WHERE mc.target_type = 'post' AND mc.target_id = p.id
              AND (mc.status = 'open' OR ap.status = 'open' OR a.created_at > ${new Date(now.getTime() - APPEAL_WINDOW_DAYS * DAY)}))
        ORDER BY p.deleted_at LIMIT ${BATCH} FOR UPDATE OF p SKIP LOCKED`;
      if (!due.length) return { count: 0, files: [] };
      const ids = due.map((d) => d.id);
      const files = await tx<{ key: string; purpose: MediaPurpose }[]>`
        DELETE FROM media WHERE id IN (SELECT media_id FROM post_media WHERE post_id = ANY(${ids}::uuid[])) RETURNING key, purpose`;
      // Moderators' records stay, without the person's words.
      await tx`UPDATE screening_flags SET matched = NULL WHERE case_id IN (SELECT id FROM moderation_cases WHERE target_id = ANY(${ids}::uuid[]))`;
      await tx`DELETE FROM posts WHERE id = ANY(${ids}::uuid[])`;
      return { count: ids.length, files: [...files] };
    });
    await removeFiles(storage, files);
    erased += count;
    if (count < BATCH) return erased;
  }
}
