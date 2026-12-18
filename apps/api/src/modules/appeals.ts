import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { APPEAL_WINDOW_DAYS, appealDecisionSchema, appealSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import type { Sql } from "../db/client.js";
import { ApiError, notFound } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { getCommunity, type CommunityRow } from "../lib/membership.js";
import { notifyAppeal } from "../lib/notify.js";
import { audit } from "../lib/safety.js";
import { mediaJson, mediaUrl, removedMediaJson, signMediaLinks } from "../lib/media.js";
import { linkJson } from "../lib/links.js";
import { parse } from "../lib/validate.js";

const idParams = z.object({ id: z.uuid("Not a valid id") });
const DAY = 86_400_000;

async function requireModerator(sql: Sql, userId: string, community: CommunityRow, now: Date) {
  const [m] = await sql<{ role: string }[]>`
    SELECT role FROM memberships WHERE user_id = ${userId} AND community_id = ${community.id} AND status = 'active'
      AND (expires_at IS NULL OR expires_at > ${now})`;
  if (!m || (m.role !== "moderator" && m.role !== "admin")) {
    throw new ApiError(403, "forbidden", `Only ${community.short_name} moderators can do this.`);
  }
}

/** Appeal columns as moderators see them, including the original decision and what it was about. */
const appealColumns = (sql: Sql, viewer: string) => sql`
  ap.id, ap.status, ap.statement, ap.created_at AS "createdAt", ap.decided_at AS "decidedAt",
  ap.user_message AS "userMessage", ap.reviewer_note AS "note",
  json_build_object('id', pr.user_id, 'handle', pr.handle, 'displayName', pr.display_name) AS appellant,
  json_build_object(
    'id', a.id, 'action', a.action, 'note', a.note, 'userMessage', a.user_message, 'createdAt', a.created_at,
    'rule', CASE WHEN r.id IS NULL THEN NULL ELSE json_build_object('position', r.position, 'title', r.title) END,
    'removedPhotos', a.removed_photos, 'removedMedia', ${removedMediaJson(sql)},
    'byYou', a.moderator_id = ${viewer}) AS decision,
  json_build_object('caseId', mc.id, 'type', mc.target_type,
    'post', CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object('id', p.id, 'body', p.body, 'media', ${mediaJson(sql)}, 'link', ${linkJson(sql)}, 'state',
              CASE WHEN p.deleted_at IS NOT NULL THEN 'deleted' ELSE p.moderation_state END) END) AS target,
  (a.moderator_id IS DISTINCT FROM ${viewer}) AS "canDecide"`;

const appealFrom = (sql: Sql) => sql`
  FROM appeals ap
  JOIN moderation_actions a ON a.id = ap.action_id
  JOIN moderation_cases mc ON mc.id = a.case_id
  JOIN profiles pr ON pr.user_id = ap.user_id
  LEFT JOIN community_rules r ON r.id = a.rule_id
  LEFT JOIN posts p ON mc.target_type = 'post' AND p.id = mc.target_id`;

export function appealRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  // The person a decision was about can appeal it once, within the window. Banned people can still appeal.
  app.post("/appeals", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { actionId, statement } = parse(appealSchema, req.body);
    const [a] = await sql<{ action: string; created_at: Date; community_id: string; target_user_id: string }[]>`
      SELECT a.action, a.created_at, mc.community_id, mc.target_user_id
      FROM moderation_actions a JOIN moderation_cases mc ON mc.id = a.case_id WHERE a.id = ${actionId}`;
    if (!a || a.target_user_id !== userId || a.action === "no_action") throw notFound("That decision");
    if (ctx.now().getTime() - a.created_at.getTime() > APPEAL_WINDOW_DAYS * DAY) {
      throw new ApiError(422, "validation_failed", `Decisions can be appealed for ${APPEAL_WINDOW_DAYS} days. This one is older.`);
    }
    const id = newId();
    const inserted = await sql`
      INSERT INTO appeals (id, action_id, user_id, community_id, statement, created_at)
      VALUES (${id}, ${actionId}, ${userId}, ${a.community_id}, ${statement}, ${ctx.now()})
      ON CONFLICT (action_id) DO NOTHING RETURNING id`;
    if (!inserted.length) throw new ApiError(422, "validation_failed", "You've already appealed this decision.");
    await audit(sql, { actorId: userId, action: "appeal.opened", entityType: "appeal", entityId: id, after: { actionId }, now: ctx.now() });
    return reply.status(201).send({ data: { id, status: "open" } });
  });

  app.get<{ Params: { slug: string } }>("/communities/:slug/mod/appeals", async (req) => {
    const userId = await ctx.requireUser(req);
    const community = await getCommunity(sql, req.params.slug);
    await requireModerator(sql, userId, community, ctx.now());
    const { status } = parse(z.object({ status: z.enum(["open", "decided"]).default("open") }), req.query);
    const rows = await sql`
      SELECT ${appealColumns(sql, userId)} ${appealFrom(sql)}
      WHERE ap.community_id = ${community.id} AND ap.user_id <> ${userId} -- never your own appeal
        AND ${status === "open" ? sql`ap.status = 'open'` : sql`ap.status <> 'open'`}
      ${status === "open" ? sql`ORDER BY ap.created_at ASC` : sql`ORDER BY ap.decided_at DESC`}
      LIMIT 100`;
    return { data: rows.map((r) => signMediaLinks(ctx.config.JWT_SECRET, r, ctx.now())) };
  });

  async function loadForModerator(userId: string, id: string) {
    const [ap] = await sql<{ slug: string }[]>`
      SELECT c.slug FROM appeals ap JOIN communities c ON c.id = ap.community_id WHERE ap.id = ${id} AND ap.user_id <> ${userId}`;
    if (!ap) throw notFound("That appeal");
    const community = await getCommunity(sql, ap.slug);
    await requireModerator(sql, userId, community, ctx.now());
  }

  app.get<{ Params: { id: string } }>("/mod/appeals/:id", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await loadForModerator(userId, id);
    const [row] = await sql`SELECT ${appealColumns(sql, userId)} ${appealFrom(sql)} WHERE ap.id = ${id}`;
    return { data: signMediaLinks(ctx.config.JWT_SECRET, row!, ctx.now()) };
  });

  /**
   * Keep or overturn a decision. Must be a different moderator from the one who made it.
   * Overturning restores a removed voice or profile photo and cancels the strike, suspension or ban (the record stays).
   */
  app.post<{ Params: { id: string } }>("/mod/appeals/:id/decision", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const input = parse(appealDecisionSchema, req.body);
    await loadForModerator(userId, id);
    const now = ctx.now();

    await sql.begin(async (tx) => {
      const [ap] = await tx<{ status: string; user_id: string; community_id: string; action_id: string; action: string; moderator_id: string | null; target_type: string; target_id: string }[]>`
        SELECT ap.status, ap.user_id, ap.community_id, ap.action_id, a.action, a.moderator_id, mc.target_type, mc.target_id
        FROM appeals ap JOIN moderation_actions a ON a.id = ap.action_id JOIN moderation_cases mc ON mc.id = a.case_id
        WHERE ap.id = ${id} FOR UPDATE OF ap`;
      if (ap!.status !== "open") throw new ApiError(422, "validation_failed", "This appeal has already been decided.");
      if (ap!.moderator_id === userId) throw new ApiError(403, "forbidden", "You made the original decision, so a different moderator must review this appeal.");

      await tx`
        UPDATE appeals SET status = ${input.decision}, reviewed_by = ${userId}, decided_at = ${now},
          reviewer_note = ${input.note || null}, user_message = ${input.userMessage || null}
        WHERE id = ${id}`;

      if (input.decision === "overturned") {
        if (ap!.target_type === "post") {
          await tx`UPDATE posts SET moderation_state = 'visible' WHERE id = ${ap!.target_id} AND moderation_state = 'removed'`;
        }
        const photos = await tx<{ id: string; key: string; purpose: "avatar" | "banner" }[]>`
          SELECT me.id, me.key, me.purpose FROM moderation_action_media am JOIN media me ON me.id = am.media_id WHERE am.action_id = ${ap!.action_id}`;
        for (const m of photos) {
          // Only if they haven't chosen a new one since.
          await tx`
            UPDATE profiles SET ${tx({ [`${m.purpose}_media_id`]: m.id, [`${m.purpose}_url`]: mediaUrl(m.key, m.purpose) })}
            WHERE user_id = ${ap!.user_id} AND ${tx(`${m.purpose}_media_id`)} IS NULL`;
        }
        await tx`UPDATE sanctions SET revoked_at = ${now} WHERE action_id = ${ap!.action_id} AND revoked_at IS NULL`;
        if (ap!.action === "ban") {
          await tx`UPDATE memberships SET status = 'active' WHERE user_id = ${ap!.user_id} AND community_id = ${ap!.community_id} AND status = 'banned'`;
        }
      }
      await notifyAppeal(tx, { recipientId: ap!.user_id, communityId: ap!.community_id, actionId: ap!.action_id, now });
      await audit(tx, { actorId: userId, action: `appeal.${input.decision}`, entityType: "appeal", entityId: id, after: { actionId: ap!.action_id }, now });
    });
    return reply.status(201).send({ data: { id, status: input.decision } });
  });
}
