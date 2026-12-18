import type { Queryable, Sql } from "../db/client.js";
import { generateOtp, hashOtp, newRefreshToken, safeEqualHex, sha256 } from "./crypto.js";
import { ApiError } from "./errors.js";
import { newId } from "./ids.js";

const CODE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const HOUR = 3_600_000;
/** Codes asked for and not used. Low, because each one is another five guesses for someone who has the password. */
const MAX_PER_HOUR = 5;
const MAX_PER_DAY = 10;
export const TRUST_DAYS = 30;

interface Deps { sql: Sql; secret: string; now: Date }

/** Start the second step. The ticket goes to the page, the code to the person's email. */
export async function newSignInCode(d: Deps, userId: string): Promise<{ id: string; ticket: string; code: string; expiresAt: Date }> {
  const id = newId();
  const ticket = newRefreshToken();
  const code = generateOtp();
  const expiresAt = new Date(d.now.getTime() + CODE_TTL_MS);
  await d.sql.begin(async (tx) => {
    await tx`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`; // many requests at once can't slip past the limit
    const [n] = await tx<{ hour: number; day: number }[]>`
      SELECT count(*) FILTER (WHERE created_at > ${new Date(d.now.getTime() - HOUR)})::int AS hour, count(*)::int AS day
      FROM web_sign_ins WHERE user_id = ${userId} AND used_at IS NULL AND created_at > ${new Date(d.now.getTime() - 24 * HOUR)}`;
    if (n!.day >= MAX_PER_DAY) throw new ApiError(429, "rate_limited", "Too many codes requested today. Try again tomorrow, or reset your password in the app.");
    if (n!.hour >= MAX_PER_HOUR) throw new ApiError(429, "rate_limited", "Too many codes requested. Use the last one we sent, or try again in an hour.");
    await tx`
      INSERT INTO web_sign_ins (id, user_id, ticket_hash, code_hash, expires_at, created_at)
      VALUES (${id}, ${userId}, ${sha256(ticket)}, ${hashOtp(d.secret, id, code)}, ${expiresAt}, ${d.now})`;
  });
  return { id, ticket, code, expiresAt };
}

/**
 * Whose code this is, or an error. Any of their codes still running works, so an email that arrives late isn't
 * useless. A wrong guess counts against all of them. The web page shows who it is with its ticket; the app is signed in.
 */
export async function useSignInCode(d: Deps, a: { code: string } & ({ ticket: string } | { userId: string })): Promise<string> {
  const result = await d.sql.begin(async (tx) => {
    const [own] = await tx<{ user_id: string }[]>`
      SELECT s.user_id FROM web_sign_ins s JOIN users u ON u.id = s.user_id AND u.status = 'active'
      WHERE ${"ticket" in a ? tx`s.ticket_hash = ${sha256(a.ticket)}` : tx`s.user_id = ${a.userId}`} AND s.used_at IS NULL AND s.expires_at > ${d.now} LIMIT 1`;
    if (!own) return { left: 0 };
    const live = await tx<{ id: string; code_hash: string; attempts: number }[]>`
      SELECT id, code_hash, attempts FROM web_sign_ins
      WHERE user_id = ${own.user_id} AND used_at IS NULL AND expires_at > ${d.now} AND attempts < ${MAX_ATTEMPTS}
      ORDER BY id FOR UPDATE`;
    if (!live.length) return { left: 0 };
    const ids = live.map((l) => l.id);
    if (live.some((l) => safeEqualHex(hashOtp(d.secret, l.id, a.code), l.code_hash))) {
      await tx`UPDATE web_sign_ins SET used_at = ${d.now} WHERE id IN ${tx(ids)}`;
      return { userId: own.user_id };
    }
    // Returned, not thrown: a throw would undo the count.
    await tx`UPDATE web_sign_ins SET attempts = attempts + 1 WHERE id IN ${tx(ids)}`;
    return { left: MAX_ATTEMPTS - 1 - Math.min(...live.map((l) => l.attempts)) };
  });
  if (result.userId !== undefined) return result.userId;
  if (!result.left) throw new ApiError(410, "code_expired", "That code no longer works. Send a new one.");
  throw new ApiError(422, "code_invalid", `That code isn't right. ${result.left} ${result.left === 1 ? "try" : "tries"} left.`);
}

export const cancelSignInCode = (sql: Sql, id: string) => sql`DELETE FROM web_sign_ins WHERE id = ${id}`;

// ── Trusted computers ───────────────────────────────────────────────────────
export async function trustDevice(sql: Sql, userId: string, now: Date): Promise<string> {
  const token = newRefreshToken();
  await sql`INSERT INTO web_trusted_devices (id, user_id, token_hash, expires_at, created_at)
            VALUES (${newId()}, ${userId}, ${sha256(token)}, ${new Date(now.getTime() + TRUST_DAYS * 24 * HOUR)}, ${now})`;
  return token;
}
export async function isTrusted(sql: Sql, userId: string, token: string | null, now: Date): Promise<boolean> {
  if (!token) return false;
  const rows = await sql`SELECT 1 FROM web_trusted_devices WHERE token_hash = ${sha256(token)} AND user_id = ${userId} AND expires_at > ${now}`;
  return rows.length > 0;
}
export const forgetDevice = (sql: Sql, token: string) => sql`DELETE FROM web_trusted_devices WHERE token_hash = ${sha256(token)}`;

/** After a password reset: every computer is asked again, and the person isn't held up by codes a thief asked for. */
export async function forgetWebSignIns(tx: Queryable, userId: string) {
  await tx`DELETE FROM web_trusted_devices WHERE user_id = ${userId}`;
  await tx`DELETE FROM web_sign_ins WHERE user_id = ${userId}`;
}
export async function sweepWebSignIns(sql: Sql, now: Date) {
  await sql`DELETE FROM web_sign_ins WHERE created_at <= ${new Date(now.getTime() - 24 * HOUR)}`;
  await sql`DELETE FROM web_trusted_devices WHERE expires_at <= ${now}`;
}
