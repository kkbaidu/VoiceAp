import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { exportDataSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError, notFound } from "../lib/errors.js";
import { exportZip } from "../lib/export.js";
import { newId } from "../lib/ids.js";
import { mailLater } from "../lib/mailer.js";
import { checkPassword } from "../lib/password-guard.js";
import { parse } from "../lib/validate.js";

const MAX_PER_DAY = 3;
const DAY = 86_400_000;
/** Long enough to try again on a bad connection. */
const TTL_MS = 15 * 60_000;

export function exportRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  // Asks for the password, so a borrowed phone isn't enough to walk off with everything.
  app.post("/me/export", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { password } = parse(exportDataSchema, req.body);
    const now = ctx.now();
    const [user] = await sql<{ password_hash: string; email: string }[]>`SELECT password_hash, login_email::text AS email FROM users WHERE id = ${userId}`;
    const ok = await checkPassword({ sql, secret: ctx.config.OTP_SECRET, now }, { email: user!.email, ip: req.ip, password, passwordHash: user!.password_hash });
    if (!ok) throw new ApiError(422, "validation_failed", "That isn't your password.", { fields: { password: "That isn't your password." } });

    const id = newId();
    const expiresAt = new Date(now.getTime() + TTL_MS);
    await sql.begin(async (tx) => {
      await tx`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`; // one request at a time, so the limit holds
      const [r] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM data_exports WHERE user_id = ${userId} AND created_at > ${new Date(now.getTime() - DAY)}`;
      if (r!.n >= MAX_PER_DAY) throw new ApiError(429, "rate_limited", `You can download your data ${MAX_PER_DAY} times a day. Try again tomorrow.`);
      await tx`INSERT INTO data_exports (id, user_id, created_at, expires_at) VALUES (${id}, ${userId}, ${now}, ${expiresAt})`;
    });
    mailLater(ctx.mailer, app.log, {
      to: user!.email,
      subject: "Your VoiceAp data was downloaded",
      text: "Someone signed in to your VoiceAp account entered your password and asked for a copy of your data.\n\nIf this wasn't you, use \"Forgot password?\" in the app to choose a new password. That signs out every phone.",
    });
    return reply.status(201).send({ data: { id, expiresAt } });
  });

  app.get<{ Params: { id: string } }>("/me/export/:id", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(z.object({ id: z.uuid("Not a valid id") }), req.params);
    const now = ctx.now();
    const [e] = await sql`SELECT 1 FROM data_exports WHERE id = ${id} AND user_id = ${userId} AND expires_at > ${now}`;
    if (!e) throw notFound("That download");
    return reply
      .header("content-type", "application/zip")
      .header("content-disposition", 'attachment; filename="voiceap-data.zip"')
      .header("cache-control", "private, no-store")
      .send(await exportZip(ctx, userId, now));
  });
}
