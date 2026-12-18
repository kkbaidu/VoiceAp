import type { FastifyInstance, FastifyRequest } from "fastify";
import { confirmVerificationSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError } from "../lib/errors.js";
import { findModerator, maskEmail, sendModeratorCode } from "../lib/moderators.js";
import { parse } from "../lib/validate.js";
import { useSignInCode } from "../lib/web-codes.js";

/** Confirming a phone before moderator tools open on it (ADR-0022). `requireSession` in app.ts does the enforcing. */
export function moderatorCodeRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;
  async function enter(req: FastifyRequest) {
    const session = await ctx.requireSession(req);
    const moderator = await findModerator(sql, session.userId, ctx.now());
    if (!moderator) throw new ApiError(403, "forbidden", "Only moderators can do this.");
    return { ...session, moderator };
  }

  app.get("/me/moderator-code", async (req) => {
    const { sessionId, moderator } = await enter(req);
    const [s] = await sql<{ needed: boolean }[]>`SELECT mod_confirmed_at IS NULL AS needed FROM sessions WHERE id = ${sessionId}`;
    return { data: { needed: s!.needed, sendTo: moderator.email && maskEmail(moderator.email) } };
  });

  app.post("/me/moderator-code", async (req, reply) => {
    const { userId, moderator } = await enter(req);
    const { sentTo, expiresAt } = await sendModeratorCode(ctx, req.log, userId, moderator, `open ${moderator.communities[0]!.shortName} moderator tools on your phone`);
    return reply.status(202).send({ data: { sentTo, expiresAt } });
  });

  app.post("/me/moderator-code/confirm", async (req, reply) => {
    const { userId, sessionId } = await enter(req);
    const { code } = parse(confirmVerificationSchema, req.body);
    await useSignInCode({ sql, secret: ctx.config.OTP_SECRET, now: ctx.now() }, { userId, code });
    await sql`UPDATE sessions SET mod_confirmed_at = ${ctx.now()} WHERE id = ${sessionId}`;
    return reply.status(204).send();
  });
}
