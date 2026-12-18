import type { FastifyInstance } from "fastify";
import { loginSchema, refreshSchema, signupSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError } from "../lib/errors.js";
import { parse } from "../lib/validate.js";
import { hashPassword, newRefreshToken, sha256 } from "../lib/crypto.js";
import { checkPassword } from "../lib/password-guard.js";
import { signAccessToken } from "../lib/tokens.js";
import { erasedOn, reopenAccount } from "../lib/accounts.js";
import { longDate } from "./accounts.js";
import { newId } from "../lib/ids.js";

const REFRESH_TTL_DAYS = 90;

export function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  async function issueSession(userId: string, userAgent: string | undefined) {
    const sessionId = newId();
    const refreshToken = newRefreshToken();
    const expires = new Date(ctx.now().getTime() + REFRESH_TTL_DAYS * 86_400_000);
    await sql`INSERT INTO sessions (id, user_id, refresh_token_hash, user_agent, expires_at)
              VALUES (${sessionId}, ${userId}, ${sha256(refreshToken)}, ${userAgent ?? null}, ${expires})`;
    return { sessionId, accessToken: await signAccessToken(ctx.config.JWT_SECRET, userId, sessionId), refreshToken };
  }

  app.post("/auth/signup", async (req, reply) => {
    const input = parse(signupSchema, req.body);
    const passwordHash = await hashPassword(input.password);
    const userId = newId();
    try {
      await sql.begin(async (tx) => {
        await tx`INSERT INTO users (id, login_email, password_hash) VALUES (${userId}, ${input.email}, ${passwordHash})`;
        await tx`INSERT INTO profiles (user_id, handle, display_name) VALUES (${userId}, ${input.handle}, ${input.displayName})`;
      });
    } catch (err) {
      const c = (err as { constraint_name?: string }).constraint_name;
      if (c === "users_login_email_key") throw new ApiError(409, "email_taken", "An account with this email already exists.");
      if (c === "profiles_handle_key") throw new ApiError(409, "handle_taken", "That handle is taken. Try another.");
      throw err;
    }
    const { sessionId: _, ...tokens } = await issueSession(userId, req.headers["user-agent"]);
    return reply.status(201).send({ data: { user: { id: userId, handle: input.handle, displayName: input.displayName }, ...tokens } });
  });

  app.post("/auth/login", async (req) => {
    const input = parse(loginSchema, req.body);
    const [user] = await sql<{ id: string; password_hash: string; status: string; deleted_at: Date | null }[]>`
      SELECT id, password_hash, status, deleted_at FROM users WHERE login_email = ${input.email}`;
    // Same message whether the email or the password is wrong.
    const wrong = () => new ApiError(401, "invalid_credentials", "That email and password don't match.");
    const known = user && user.status !== "suspended" ? user : undefined;
    const ok = await checkPassword({ sql, secret: ctx.config.OTP_SECRET, now: ctx.now() },
      { email: input.email, ip: req.ip, password: input.password, passwordHash: known?.password_hash ?? null });
    if (!ok || !known) throw wrong();
    if (known.status === "deleted") {
      const until = erasedOn(known.deleted_at!);
      if (until <= ctx.now()) throw wrong();
      if (!input.restore) throw new ApiError(403, "account_deleted", `You deleted this account. It will be erased on ${longDate(until)}.`);
      if (!(await sql.begin((tx) => reopenAccount(tx, known.id, ctx.now())))) throw wrong();
    }
    const { sessionId: _, ...tokens } = await issueSession(known.id, req.headers["user-agent"]);
    return { data: tokens };
  });

  // Rotating refresh tokens: each token works once.
  app.post("/auth/refresh", async (req) => {
    const { refreshToken } = parse(refreshSchema, req.body);
    const [session] = await sql<{ id: string; user_id: string }[]>`
      UPDATE sessions SET revoked_at = now()
      WHERE refresh_token_hash = ${sha256(refreshToken)} AND revoked_at IS NULL AND expires_at > ${ctx.now()}
      RETURNING id, user_id`;
    if (!session) throw new ApiError(401, "unauthenticated", "Your session has expired. Sign in again.");
    const { sessionId, ...tokens } = await issueSession(session.user_id, req.headers["user-agent"]);
    // Same phone, new session: keep its push notifications going.
    await sql`UPDATE devices SET session_id = ${sessionId} WHERE session_id = ${session.id}`;
    return { data: tokens };
  });

  app.post("/auth/logout", async (req, reply) => {
    const { userId, sessionId } = await ctx.requireSession(req);
    await sql`UPDATE sessions SET revoked_at = now() WHERE id = ${sessionId} AND user_id = ${userId}`;
    await sql`DELETE FROM devices WHERE session_id = ${sessionId}`;
    return reply.status(204).send();
  });
}
