import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { screenTermSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError, notFound } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { getCommunity } from "../lib/membership.js";
import { comparable } from "../lib/phrases.js";
import { audit } from "../lib/safety.js";
import { parse } from "../lib/validate.js";
import { requireModerator } from "./moderation.js";

const MAX_TERMS = 500;

/** Words a community's moderators want to be told about. Moderators only: knowing the list makes it easy to dodge. */
export function screeningRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;
  const enter = async (userId: string, slug: string) => {
    const community = await getCommunity(sql, slug);
    await requireModerator(sql, userId, community, ctx.now());
    return community;
  };

  app.get<{ Params: { slug: string } }>("/communities/:slug/mod/terms", async (req) => {
    const community = await enter(await ctx.requireUser(req), req.params.slug);
    return { data: await sql`SELECT id, phrase, reason, created_at AS "createdAt" FROM screening_terms WHERE community_id = ${community.id} ORDER BY key` };
  });

  app.post<{ Params: { slug: string } }>("/communities/:slug/mod/terms", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const community = await enter(userId, req.params.slug);
    const { phrase, reason } = parse(screenTermSchema, req.body);
    const key = comparable(phrase)[0]!;
    // One or two letters would match half of everything.
    if (key.length < 3) throw new ApiError(422, "validation_failed", "Use at least 3 letters.", { fields: { phrase: "Use at least 3 letters." } });
    const [n] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM screening_terms WHERE community_id = ${community.id}`;
    if (n!.n >= MAX_TERMS) throw new ApiError(422, "validation_failed", `You can watch up to ${MAX_TERMS} words. Remove some first.`);
    const row = await sql.begin(async (tx) => {
      const [t] = await tx<{ id: string }[]>`
        INSERT INTO screening_terms (id, community_id, phrase, key, reason, created_by, created_at)
        VALUES (${newId()}, ${community.id}, ${phrase}, ${key}, ${reason}, ${userId}, ${ctx.now()})
        ON CONFLICT (community_id, key) DO UPDATE SET reason = EXCLUDED.reason
        RETURNING id, phrase, reason, created_at AS "createdAt"`;
      await audit(tx, { actorId: userId, action: "screening_term.added", entityType: "screening_term", entityId: t!.id, after: { phrase, reason }, now: ctx.now() });
      return t!;
    });
    return reply.status(201).send({ data: row });
  });

  app.delete<{ Params: { slug: string; id: string } }>("/communities/:slug/mod/terms/:id", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const community = await enter(userId, req.params.slug);
    const { id } = parse(z.object({ id: z.uuid("Not a valid id") }), { id: req.params.id });
    await sql.begin(async (tx) => {
      const [t] = await tx<{ phrase: string; reason: string }[]>`DELETE FROM screening_terms WHERE id = ${id} AND community_id = ${community.id} RETURNING phrase, reason`;
      if (!t) throw notFound("That word");
      await audit(tx, { actorId: userId, action: "screening_term.removed", entityType: "screening_term", entityId: id, before: { ...t }, now: ctx.now() });
    });
    return reply.status(204).send();
  });
}
