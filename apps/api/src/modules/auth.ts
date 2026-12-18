import type { FastifyInstance } from "fastify";
import { loginSchema, refreshSchema, signupSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError } from "../lib/errors.js";
import { parse } from "../lib/validate.js";
import { hashPassword, newRefreshToken, sha256 } from "../lib/crypto.js";
import { findAccount, wrongPassword } from "../lib/sign-in.js";
import { signAccessToken } from "../lib/tokens.js";
import { reopenAccount } from "../lib/accounts.js";
import { longDate } from "./accounts.js";
import { newId } from "../lib/ids.js";

const REFRESH_TTL_DAYS = 90;

export function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  async function issueSession(userId: string, userAgent: string | undefined, modConfirmedAt: Date | null = null) {
    const sessionId = newId();
    const refreshToken = newRefreshToken();
    const expires = new Date(ctx.now().getTime() + REFRESH_TTL_DAYS * 86_400_000);
    await sql`INSERT INTO sessions (id, user_id, refresh_token_hash, user_agent, expires_at, mod_confirmed_at)
              VALUES (${sessionId}, ${userId}, ${sha256(refreshToken)}, ${userAgent ?? null}, ${expires}, ${modConfirmedAt})`;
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
    const account = await findAccount(ctx, { email: input.email, password: input.password, ip: req.ip });
    if (account.deletedUntil) {
      if (!input.restore) throw new ApiError(403, "account_deleted", `You deleted this account. It will be erased on ${longDate(account.deletedUntil)}.`);
      if (!(await sql.begin((tx) => reopenAccount(tx, account.id, ctx.now())))) throw wrongPassword();
    }
    const { sessionId: _, ...tokens } = await issueSession(account.id, req.headers["user-agent"]);
    return { data: tokens };
  });

  // Rotating refresh tokens: each token works once.
  app.post("/auth/refresh", async (req) => {
    const { refreshToken } = parse(refreshSchema, req.body);
    const [session] = await sql<{ id: string; user_id: string; mod_confirmed_at: Date | null }[]>`
      UPDATE sessions SET revoked_at = now()
      WHERE refresh_token_hash = ${sha256(refreshToken)} AND kind = 'app' AND revoked_at IS NULL AND expires_at > ${ctx.now()}
      RETURNING id, user_id, mod_confirmed_at`;
    if (!session) throw new ApiError(401, "unauthenticated", "Your session has expired. Sign in again.");
    const { sessionId, ...tokens } = await issueSession(session.user_id, req.headers["user-agent"], session.mod_confirmed_at);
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
