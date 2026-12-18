import type { Ctx } from "../app.js";
import { erasedOn } from "./accounts.js";
import { ApiError } from "./errors.js";
import { checkPassword } from "./password-guard.js";

export const wrongPassword = () => new ApiError(401, "invalid_credentials", "That email and password don't match.");

/**
 * The account this email and password belong to. Says the same thing whether the email or the password is wrong.
 * `deletedUntil` is set when the owner deleted the account and can still bring it back.
 */
export async function findAccount(ctx: Ctx, a: { email: string; password: string; ip: string }): Promise<{ id: string; deletedUntil: Date | null }> {
  const { sql } = ctx;
  const [user] = await sql<{ id: string; password_hash: string; status: string; deleted_at: Date | null }[]>`
    SELECT id, password_hash, status, deleted_at FROM users WHERE login_email = ${a.email}`;
  const known = user && user.status !== "suspended" ? user : undefined;
  const ok = await checkPassword({ sql, secret: ctx.config.OTP_SECRET, now: ctx.now() },
    { email: a.email, ip: a.ip, password: a.password, passwordHash: known?.password_hash ?? null });
  if (!ok || !known) throw wrongPassword();
  if (known.status !== "deleted") return { id: known.id, deletedUntil: null };
  const until = erasedOn(known.deleted_at!);
  if (until <= ctx.now()) throw wrongPassword();
  return { id: known.id, deletedUntil: until };
}
