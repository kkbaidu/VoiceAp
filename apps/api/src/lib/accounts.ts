import { ACCOUNT_GRACE_DAYS, type MediaPurpose } from "@voiceap/shared";
import type { Queryable, Sql } from "../db/client.js";
import { hashEmail } from "./crypto.js";
import { newId } from "./ids.js";
import { removeFiles } from "./media.js";
import type { Storage } from "./storage.js";

const GRACE_MS = ACCOUNT_GRACE_DAYS * 86_400_000;
export const erasedOn = (deletedAt: Date) => new Date(deletedAt.getTime() + GRACE_MS);

interface Touched { reply_to_id: string | null; quote_of_id: string | null; revoice_of_id: string | null }

/** Count replies, quotes and revoices again on the voices these ones pointed at. */
async function recount(tx: Queryable, rows: Touched[]) {
  const ids = [...new Set(rows.flatMap((r) => [r.reply_to_id, r.quote_of_id, r.revoice_of_id]).filter((x): x is string => !!x))];
  if (!ids.length) return;
  await tx`
    UPDATE posts p SET
      reply_count   = (SELECT count(*) FROM posts x WHERE x.reply_to_id = p.id AND x.deleted_at IS NULL),
      quote_count   = (SELECT count(*) FROM posts x WHERE x.quote_of_id = p.id AND x.deleted_at IS NULL),
      revoice_count = (SELECT count(*) FROM posts x WHERE x.revoice_of_id = p.id AND x.deleted_at IS NULL)
    WHERE p.id = ANY(${ids}::uuid[])`;
}

/**
 * Close an account at once: signed out everywhere, invisible, voices gone. Nothing is erased yet, so signing
 * in within the grace period brings it all back. Voices closed here carry the account's own deletion time,
 * which tells them apart from voices the person had deleted before.
 */
export async function closeAccount(tx: Queryable, userId: string, now: Date) {
  await tx`UPDATE users SET status = 'deleted', deleted_at = ${now} WHERE id = ${userId} AND status = 'active'`;
  await tx`UPDATE sessions SET revoked_at = ${now} WHERE user_id = ${userId} AND revoked_at IS NULL`;
  await tx`DELETE FROM devices WHERE user_id = ${userId}`;
  await recount(tx, await tx<Touched[]>`
    UPDATE posts SET deleted_at = ${now} WHERE author_id = ${userId} AND deleted_at IS NULL
    RETURNING reply_to_id, quote_of_id, revoice_of_id`);
}

/** Undo closeAccount. False when it's too late. */
export async function reopenAccount(tx: Queryable, userId: string, now: Date): Promise<boolean> {
  const [u] = await tx<{ deleted_at: Date }[]>`
    SELECT deleted_at FROM users WHERE id = ${userId} AND status = 'deleted' AND deleted_at > ${new Date(now.getTime() - GRACE_MS)} FOR UPDATE`;
  if (!u) return false;
  await tx`UPDATE users SET status = 'active', deleted_at = NULL WHERE id = ${userId}`;
  await recount(tx, await tx<Touched[]>`
    UPDATE posts SET deleted_at = NULL WHERE author_id = ${userId} AND deleted_at = ${u.deleted_at}
    RETURNING reply_to_id, quote_of_id, revoice_of_id`);
  return true;
}

/**
 * Erase accounts whose grace period is over: the person, their voices, photos, likes, follows and settings.
 * Waits while a report about them or an appeal of theirs is open, so deleting isn't a way out of moderation.
 */
export async function eraseClosedAccounts(d: { sql: Sql; storage: Storage; secret: string }, now: Date): Promise<number> {
  const due = await d.sql<{ id: string }[]>`
    SELECT id FROM users WHERE status = 'deleted' AND deleted_at <= ${new Date(now.getTime() - GRACE_MS)} ORDER BY deleted_at LIMIT 50`;
  let erased = 0;
  for (const { id } of due) {
    const files = await d.sql.begin(async (tx) => {
      const [u] = await tx`
        SELECT 1 FROM users u WHERE u.id = ${id} AND u.status = 'deleted'
          AND NOT EXISTS (SELECT 1 FROM moderation_cases mc WHERE mc.target_user_id = u.id AND mc.status = 'open')
          AND NOT EXISTS (SELECT 1 FROM appeals a WHERE a.user_id = u.id AND a.status = 'open')
        FOR UPDATE`;
      if (!u) return null;

      const sanctions = await tx<{ email: string; community_id: string; kind: string; starts_at: Date; ends_at: Date | null }[]>`
        SELECT e.email::text AS email, c.id AS community_id, s.kind, min(s.starts_at) AS starts_at,
               CASE WHEN bool_or(s.ends_at IS NULL) THEN NULL ELSE max(s.ends_at) END AS ends_at
        FROM sanctions s JOIN user_emails e ON e.user_id = s.user_id
        JOIN communities c ON s.community_id IS NULL OR c.id = s.community_id
        WHERE s.user_id = ${id} AND s.kind IN ('suspension','ban') AND s.revoked_at IS NULL AND (s.ends_at IS NULL OR s.ends_at > ${now})
        GROUP BY e.email, c.id, s.kind`;
      for (const s of sanctions) {
        await tx`
          INSERT INTO carried_sanctions (email_hash, community_id, kind, starts_at, ends_at)
          VALUES (${hashEmail(d.secret, s.email)}, ${s.community_id}, ${s.kind}, ${s.starts_at}, ${s.ends_at})
          ON CONFLICT (email_hash, community_id, kind) DO UPDATE SET ends_at = EXCLUDED.ends_at`;
      }

      // Other people's numbers, before the rows they count disappear with the account.
      await tx`UPDATE posts SET like_count = greatest(like_count - 1, 0) WHERE id IN (SELECT post_id FROM likes WHERE user_id = ${id})`;
      await tx`UPDATE profiles SET follower_count = greatest(follower_count - 1, 0) WHERE user_id IN (SELECT followee_id FROM follows WHERE follower_id = ${id})`;
      await tx`UPDATE profiles SET following_count = greatest(following_count - 1, 0) WHERE user_id IN (SELECT follower_id FROM follows WHERE followee_id = ${id})`;
      const media = await tx<{ key: string; purpose: MediaPurpose }[]>`SELECT key, purpose FROM media WHERE uploader_id = ${id}`;
      await tx`DELETE FROM users WHERE id = ${id}`;
      return [...media];
    });
    if (!files) continue;
    await removeFiles(d.storage, files);
    erased++;
  }
  await d.sql`DELETE FROM carried_sanctions WHERE ends_at <= ${now}`;
  await d.sql`DELETE FROM password_resets WHERE created_at < ${new Date(now.getTime() - 86_400_000)}`;
  return erased;
}

/** Give a newly verified account the ban or suspension its email had before. Returns whether it's banned. */
export async function applyCarriedSanctions(tx: Queryable, a: { userId: string; communityId: string; email: string; secret: string; now: Date }): Promise<boolean> {
  const rows = await tx<{ kind: string; starts_at: Date; ends_at: Date | null }[]>`
    DELETE FROM carried_sanctions WHERE email_hash = ${hashEmail(a.secret, a.email)} AND community_id = ${a.communityId}
    RETURNING kind, starts_at, ends_at`;
  const live = rows.filter((r) => !r.ends_at || r.ends_at > a.now);
  for (const r of live) {
    await tx`INSERT INTO sanctions (id, user_id, community_id, kind, starts_at, ends_at)
             VALUES (${newId()}, ${a.userId}, ${a.communityId}, ${r.kind}, ${r.starts_at}, ${r.ends_at})`;
  }
  return live.some((r) => r.kind === "ban");
}
