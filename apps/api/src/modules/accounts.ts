import type { FastifyInstance } from "fastify";
import { ACCOUNT_GRACE_DAYS, deleteAccountSchema, forgotPasswordSchema, resetPasswordSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { closeAccount, erasedOn } from "../lib/accounts.js";
import { generateOtp, hashEmail, hashOtp, hashPassword, safeEqualHex } from "../lib/crypto.js";
import { ApiError } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { checkPassword, forgetAttempts } from "../lib/password-guard.js";
import { mailLater, type Mail } from "../lib/mailer.js";
import { forgetWebSignIns } from "../lib/web-codes.js";
import { parse } from "../lib/validate.js";

const CODE_TTL_MS = 10 * 60_000;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

export const longDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Accra" });

export function accountRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;
  const sendLater = (mail: Mail) => mailLater(ctx.mailer, app.log, mail);

  // Always the same answer, so nobody can find out who has an account.
  app.post("/auth/password/forgot", async (req, reply) => {
    const { email } = parse(forgotPasswordSchema, req.body);
    const now = ctx.now();
    const emailHash = hashEmail(ctx.config.OTP_SECRET, email);
    const [r] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM password_resets WHERE email_hash = ${emailHash} AND created_at > ${new Date(now.getTime() - 3_600_000)}`;
    if (r!.n >= MAX_CODES_PER_HOUR) throw new ApiError(429, "rate_limited", "Too many codes requested. Use the last one we sent, or try again in an hour.");

    // Closed accounts too: resetting the password is how someone gets back in to restore one.
    const [user] = await sql<{ id: string }[]>`SELECT id FROM users WHERE login_email = ${email} AND status IN ('active','deleted')`;
    const id = newId();
    const code = generateOtp();
    await sql`
      INSERT INTO password_resets (id, email_hash, user_id, code_hash, expires_at, created_at)
      VALUES (${id}, ${emailHash}, ${user?.id ?? null}, ${hashOtp(ctx.config.OTP_SECRET, id, code)}, ${new Date(now.getTime() + CODE_TTL_MS)}, ${now})`;
    if (user) {
      sendLater({
        to: email,
        subject: `${code} is your VoiceAp password code`,
        text: [
          `Your code to choose a new VoiceAp password is: ${code}`, "",
          "It expires in 10 minutes. Don't share it with anyone: VoiceAp will never ask you for it.", "",
          "If you didn't ask for this, you can ignore this email. Your password hasn't changed.",
        ].join("\n"),
      });
    }
    return reply.status(202).send({ data: { expiresAt: new Date(now.getTime() + CODE_TTL_MS) } });
  });

  // Any code still running works, so an email that arrives late isn't useless. A wrong guess counts against all of them.
  app.post("/auth/password/reset", async (req, reply) => {
    const { email, code, password } = parse(resetPasswordSchema, req.body);
    const now = ctx.now();
    const passwordHash = await hashPassword(password);
    const done = await sql.begin(async (tx) => {
      const live = await tx<{ id: string; user_id: string | null; code_hash: string }[]>`
        SELECT id, user_id, code_hash FROM password_resets
        WHERE email_hash = ${hashEmail(ctx.config.OTP_SECRET, email)} AND used_at IS NULL AND expires_at > ${now} AND attempts < ${MAX_ATTEMPTS}
        FOR UPDATE`;
      const match = live.find((l) => safeEqualHex(hashOtp(ctx.config.OTP_SECRET, l.id, code), l.code_hash));
      if (!match?.user_id) {
        // Returned, not thrown: a throw would undo the count.
        if (live.length) await tx`UPDATE password_resets SET attempts = attempts + 1 WHERE id IN ${tx(live.map((l) => l.id))}`;
        return false;
      }
      await tx`UPDATE password_resets SET used_at = ${now} WHERE id IN ${tx(live.map((l) => l.id))}`;
      await tx`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${match.user_id}`;
      // Whoever knew the old password is signed out everywhere.
      await tx`UPDATE sessions SET revoked_at = ${now} WHERE user_id = ${match.user_id} AND revoked_at IS NULL`;
      await tx`DELETE FROM devices WHERE user_id = ${match.user_id}`;
      await forgetWebSignIns(tx, match.user_id);
      await tx`UPDATE data_exports SET expires_at = ${now} WHERE user_id = ${match.user_id} AND expires_at > ${now}`;
      await forgetAttempts(tx, ctx.config.OTP_SECRET, email);
      return true;
    });
    if (!done) throw new ApiError(422, "code_invalid", "That code isn't right or has expired. Check it, or send a new one.");
    sendLater({
      to: email,
      subject: "Your VoiceAp password was changed",
      text: "Your VoiceAp password was just changed, and every phone was signed out.\n\nIf this wasn't you, someone may be able to read your email. Change your email password, then reset your VoiceAp password again.",
    });
    return reply.status(204).send();
  });

  // Asks for the password again, so a borrowed phone isn't enough.
  app.post("/me/delete", async (req) => {
    const userId = await ctx.requireUser(req);
    const { password } = parse(deleteAccountSchema, req.body);
    const [user] = await sql<{ password_hash: string; email: string }[]>`SELECT password_hash, login_email::text AS email FROM users WHERE id = ${userId}`;
    // Same limit as signing in, or this would be a way to keep guessing.
    const ok = await checkPassword({ sql, secret: ctx.config.OTP_SECRET, now: ctx.now() },
      { email: user!.email, ip: req.ip, password, passwordHash: user!.password_hash });
    if (!ok) {
      throw new ApiError(422, "validation_failed", "That isn't your password.", { fields: { password: "That isn't your password." } });
    }
    const now = ctx.now();
    await sql.begin((tx) => closeAccount(tx, userId, now));
    const erasedAt = erasedOn(now);
    sendLater({
      to: user!.email,
      subject: "Your VoiceAp account is closed",
      text: [
        `You deleted your VoiceAp account. Nobody can see your profile or voices any more, and everything will be erased on ${longDate(erasedAt)}.`, "",
        `Changed your mind? Sign in within ${ACCOUNT_GRACE_DAYS} days to get it all back.`, "",
        "If this wasn't you, use \"Forgot password?\" in the app to take your account back.",
      ].join("\n"),
    });
    return { data: { erasedAt } };
  });
}
