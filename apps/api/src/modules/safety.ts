import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { muteSchema, mutedWordSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import type { Queryable } from "../db/client.js";
import { ApiError, notFound } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { parse } from "../lib/validate.js";

const idParams = z.object({ id: z.uuid("Not a valid id") });
const DAY = 86_400_000;
const until = (now: Date, days?: number) => (days ? new Date(now.getTime() + days * DAY) : null);

/** Remove a follow (if any) and keep the counters right. */
async function unfollow(tx: Queryable, follower: string, followee: string) {
  const deleted = await tx`DELETE FROM follows WHERE follower_id = ${follower} AND followee_id = ${followee} RETURNING 1`;
  if (deleted.length) {
    await tx`UPDATE profiles SET follower_count = follower_count - 1 WHERE user_id = ${followee}`;
    await tx`UPDATE profiles SET following_count = following_count - 1 WHERE user_id = ${follower}`;
  }
}

/** Block, mute and muted words: tools anyone can use on their own (docs/08 §2.3). */
export function safetyRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  async function requireOtherUser(viewer: string, id: string, verb: string) {
    if (id === viewer) throw new ApiError(422, "validation_failed", `You can't ${verb} yourself.`);
    const [u] = await sql`SELECT 1 FROM users WHERE id = ${id}`;
    if (!u) throw notFound("That person");
  }

  // Blocking: neither person sees the other's voices, and they can't follow, reply to or like each other.
  // Both follows are removed. The blocked person isn't notified.
  app.post<{ Params: { id: string } }>("/users/:id/block", async (req) => {
    const viewer = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await requireOtherUser(viewer, id, "block");
    await sql.begin(async (tx) => {
      await tx`INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (${viewer}, ${id}, ${ctx.now()}) ON CONFLICT DO NOTHING`;
      await unfollow(tx, viewer, id);
      await unfollow(tx, id, viewer);
      await tx`DELETE FROM notifications WHERE (recipient_id = ${viewer} AND actor_id = ${id}) OR (recipient_id = ${id} AND actor_id = ${viewer})`;
    });
    return { data: { blocked: true } };
  });

  app.delete<{ Params: { id: string } }>("/users/:id/block", async (req) => {
    const viewer = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await sql`DELETE FROM blocks WHERE blocker_id = ${viewer} AND blocked_id = ${id}`;
    return { data: { blocked: false } };
  });

  // Muting: their voices leave your feeds and their activity leaves your notifications. They can't tell.
  app.post<{ Params: { id: string } }>("/users/:id/mute", async (req) => {
    const viewer = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const { days } = parse(muteSchema, req.body ?? {});
    await requireOtherUser(viewer, id, "mute");
    const expiresAt = until(ctx.now(), days);
    await sql`
      INSERT INTO mutes (muter_id, muted_id, created_at, expires_at) VALUES (${viewer}, ${id}, ${ctx.now()}, ${expiresAt})
      ON CONFLICT (muter_id, muted_id) DO UPDATE SET expires_at = EXCLUDED.expires_at, created_at = EXCLUDED.created_at`;
    return { data: { muted: true, expiresAt } };
  });

  app.delete<{ Params: { id: string } }>("/users/:id/mute", async (req) => {
    const viewer = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await sql`DELETE FROM mutes WHERE muter_id = ${viewer} AND muted_id = ${id}`;
    return { data: { muted: false } };
  });

  const person = sql`json_build_object('id', pr.user_id, 'handle', pr.handle, 'displayName', pr.display_name, 'avatarUrl', pr.avatar_url)`;

  app.get("/me/blocks", async (req) => {
    const viewer = await ctx.requireUser(req);
    const rows = await sql`
      SELECT ${person} AS user, b.created_at AS "since"
      FROM blocks b JOIN profiles pr ON pr.user_id = b.blocked_id
      WHERE b.blocker_id = ${viewer} ORDER BY b.created_at DESC`;
    return { data: rows };
  });

  app.get("/me/mutes", async (req) => {
    const viewer = await ctx.requireUser(req);
    const rows = await sql`
      SELECT ${person} AS user, m.created_at AS "since", m.expires_at AS "expiresAt"
      FROM mutes m JOIN profiles pr ON pr.user_id = m.muted_id
      WHERE m.muter_id = ${viewer} AND (m.expires_at IS NULL OR m.expires_at > ${ctx.now()})
      ORDER BY m.created_at DESC`;
    return { data: rows };
  });

  // Muted words hide matching voices from your feeds (whole words, any case).
  app.get("/me/muted-words", async (req) => {
    const viewer = await ctx.requireUser(req);
    const rows = await sql`
      SELECT id, phrase::text AS phrase, created_at AS "createdAt", expires_at AS "expiresAt" FROM muted_words
      WHERE user_id = ${viewer} AND (expires_at IS NULL OR expires_at > ${ctx.now()}) ORDER BY created_at DESC`;
    return { data: rows };
  });

  app.post("/me/muted-words", async (req, reply) => {
    const viewer = await ctx.requireUser(req);
    const { phrase, days } = parse(mutedWordSchema, req.body);
    const [count] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM muted_words WHERE user_id = ${viewer}`;
    if (count!.n >= 200) throw new ApiError(422, "validation_failed", "You can mute up to 200 words. Remove some first.");
    const [row] = await sql`
      INSERT INTO muted_words (id, user_id, phrase, created_at, expires_at)
      VALUES (${newId()}, ${viewer}, ${phrase}, ${ctx.now()}, ${until(ctx.now(), days)})
      ON CONFLICT (user_id, phrase) DO UPDATE SET expires_at = EXCLUDED.expires_at
      RETURNING id, phrase::text AS phrase, created_at AS "createdAt", expires_at AS "expiresAt"`;
    return reply.status(201).send({ data: row });
  });

  app.delete<{ Params: { id: string } }>("/me/muted-words/:id", async (req, reply) => {
    const viewer = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await sql`DELETE FROM muted_words WHERE id = ${id} AND user_id = ${viewer}`;
    return reply.status(204).send();
  });
}
