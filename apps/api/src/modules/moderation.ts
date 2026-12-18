import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { REPORT_REASONS, departsFromLadder, modActionSchema, reportSchema, suggestedStep } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import type { Queryable, Sql } from "../db/client.js";
import { ApiError, notFound } from "../lib/errors.js";
import { LOOKING_MS, OVERDUE_MS, openCase } from "../lib/cases.js";
import { ladderFor, strikesSince } from "../lib/ladder.js";
import { newId } from "../lib/ids.js";
import { getCommunity, requireMember, type CommunityRow } from "../lib/membership.js";
import { mediaJson, removedMediaJson, signMediaLinks } from "../lib/media.js";
import { linkJson } from "../lib/links.js";
import { notifyModeration } from "../lib/notify.js";
import { audit, requireUnderReportLimit } from "../lib/safety.js";
import { parse } from "../lib/validate.js";

const SEVERITY = Object.fromEntries(REPORT_REASONS.map((r) => [r.id, r.severity])) as Record<string, number>;
/** Reports at this severity hide a voice at once, pending review (docs/08 §2). */
const AUTO_HIDE_SEVERITY = 5;
const idParams = z.object({ id: z.uuid("Not a valid id") });

/** Moderators and admins of the community only. */
export async function requireModerator(sql: Sql, userId: string, community: CommunityRow, now: Date) {
  const [m] = await sql<{ role: string }[]>`
    SELECT role FROM memberships
    WHERE user_id = ${userId} AND community_id = ${community.id} AND status = 'active'
      AND (expires_at IS NULL OR expires_at > ${now})`;
  if (!m || (m.role !== "moderator" && m.role !== "admin")) {
    throw new ApiError(403, "forbidden", `Only ${community.short_name} moderators can do this.`);
  }
}

/** The reported voice or person, as moderators see it (including hidden and removed voices). */
const targetJson = (sql: Sql) => sql`
  json_build_object(
    'type', mc.target_type,
    'user', json_build_object('id', pr.user_id, 'handle', pr.handle, 'displayName', pr.display_name, 'avatarUrl', pr.avatar_url),
    -- On account cases: the photos on their profile now
    'photos', COALESCE((SELECT json_agg(json_build_object('id', me.id, 'purpose', me.purpose, 'url', '/v1/media/' || me.key || '/' || me.purpose) ORDER BY me.purpose)
                        FROM media me WHERE mc.target_type = 'user' AND me.id IN (pr.avatar_media_id, pr.banner_media_id)), '[]'::json),
    'post', CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object(
              'id', p.id, 'body', p.body, 'media', ${mediaJson(sql)}, 'link', ${linkJson(sql)}, 'createdAt', p.created_at, 'state',
              CASE WHEN p.deleted_at IS NOT NULL THEN 'deleted' ELSE p.moderation_state END) END)`;

const caseColumns = (sql: Sql, viewer: string, now: Date) => sql`
  mc.id, mc.status, mc.severity, mc.report_count AS "reportCount", mc.auto_hidden AS "autoHidden",
  mc.status = 'open' AND COALESCE(mc.urgent_at <= ${new Date(now.getTime() - OVERDUE_MS)}, false) AS overdue,
  -- Other moderators with it open now. Not shown to the person the case is about.
  (SELECT COALESCE(json_agg(json_build_object('handle', vp.handle, 'displayName', vp.display_name) ORDER BY v.seen_at DESC), '[]')
     FROM case_viewers v JOIN profiles vp ON vp.user_id = v.user_id
     WHERE v.case_id = mc.id AND v.user_id <> ${viewer} AND mc.target_user_id <> ${viewer} AND mc.status = 'open'
       AND v.seen_at > ${new Date(now.getTime() - LOOKING_MS)}) AS looking,
  mc.opened_at AS "openedAt", mc.resolved_at AS "resolvedAt",
  ${targetJson(sql)} AS target,
  (SELECT json_agg(json_build_object('reason', x.reason, 'count', x.n) ORDER BY x.n DESC, x.reason)
     FROM (SELECT reason, count(*)::int AS n FROM reports WHERE case_id = mc.id GROUP BY reason) x) AS reasons,
  -- Found by the automatic check, not by a person
  (SELECT COALESCE(json_agg(json_build_object('reason', sf.reason, 'matched', sf.matched) ORDER BY sf.reason), '[]')
     FROM screening_flags sf WHERE sf.case_id = mc.id) AS flags`;

const caseFrom = (sql: Sql) => sql`
  FROM moderation_cases mc
  JOIN profiles pr ON pr.user_id = mc.target_user_id
  LEFT JOIN posts p ON mc.target_type = 'post' AND p.id = mc.target_id`;

/**
 * Take photos off a profile and keep them for a possible appeal. The moderator names the exact photos they
 * saw, so one the person added since can't be removed by mistake.
 */
async function takeDownPhotos(tx: Queryable, a: { userId: string; actionId: string; mediaIds: string[] }) {
  const ids = [...new Set(a.mediaIds)];
  const [p] = await tx<{ avatar: string | null; banner: string | null }[]>`
    SELECT avatar_media_id AS avatar, banner_media_id AS banner FROM profiles WHERE user_id = ${a.userId} FOR UPDATE`;
  const removed = (["avatar", "banner"] as const).filter((slot) => p?.[slot] && ids.includes(p[slot]!));
  if (removed.length !== ids.length) {
    throw new ApiError(422, "validation_failed", "They've changed that photo since you opened this case. Open it again to see the new one.");
  }
  const clear = Object.fromEntries(removed.flatMap((slot) => [[`${slot}_media_id`, null], [`${slot}_url`, null]]));
  await tx`UPDATE profiles SET ${tx(clear)} WHERE user_id = ${a.userId}`;
  for (const id of ids) await tx`INSERT INTO moderation_action_media (action_id, media_id) VALUES (${a.actionId}, ${id})`;
  await tx`UPDATE moderation_actions SET removed_photos = ${removed} WHERE id = ${a.actionId}`;
  return removed;
}

export function moderationRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;
  /** Photos on hidden voices, and removed profile photos, only load through signed links. */
  const withSignedPhotos = <T extends object>(row: T) => signMediaLinks(ctx.config.JWT_SECRET, row, ctx.now());

  // ── Reporting (any member) ────────────────────────────────────────────────
  app.post("/reports", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const input = parse(reportSchema, req.body);
    const community = await requireMember(sql, userId, input.community, ctx.now());
    await requireUnderReportLimit(sql, userId, ctx.now());

    let targetUserId: string;
    let postState: string | null = null;
    if (input.targetType === "post") {
      const [p] = await sql<{ author_id: string; moderation_state: string }[]>`
        SELECT author_id, moderation_state FROM posts
        WHERE id = ${input.targetId} AND community_id = ${community.id} AND deleted_at IS NULL AND moderation_state <> 'removed'`;
      if (!p) throw notFound("That voice");
      targetUserId = p.author_id;
      postState = p.moderation_state;
    } else {
      const [u] = await sql`SELECT 1 FROM users WHERE id = ${input.targetId}`;
      if (!u) throw notFound("That person");
      targetUserId = input.targetId;
    }
    if (targetUserId === userId) throw new ApiError(422, "validation_failed", "You can't report yourself.");

    const severity = SEVERITY[input.reason]!;
    const now = ctx.now();
    await sql.begin(async (tx) => {
      const caseId = await openCase(tx, { communityId: community.id, targetType: input.targetType, targetId: input.targetId, targetUserId, severity, reporterId: userId, now });
      const inserted = await tx`
        INSERT INTO reports (id, reporter_id, community_id, case_id, target_type, target_id, reason, details, created_at)
        VALUES (${newId()}, ${userId}, ${community.id}, ${caseId}, ${input.targetType}, ${input.targetId}, ${input.reason},
                ${input.details || null}, ${now})
        ON CONFLICT (case_id, reporter_id) DO NOTHING RETURNING 1`;
      if (inserted.length) await tx`UPDATE moderation_cases SET report_count = report_count + 1 WHERE id = ${caseId}`;

      if (input.targetType === "post" && severity >= AUTO_HIDE_SEVERITY && postState === "visible") {
        await tx`UPDATE posts SET moderation_state = 'hidden' WHERE id = ${input.targetId}`;
        await tx`UPDATE moderation_cases SET auto_hidden = true WHERE id = ${caseId}`;
        await audit(tx, { actorId: null, action: "post.auto_hidden", entityType: "post", entityId: input.targetId,
                          after: { reason: input.reason, caseId }, now });
      }
    });
    return reply.status(201).send({ data: { received: true } });
  });

  // ── Moderator queue ───────────────────────────────────────────────────────
  app.get<{ Params: { slug: string } }>("/communities/:slug/mod/cases", async (req) => {
    const userId = await ctx.requireUser(req);
    const community = await getCommunity(sql, req.params.slug);
    await requireModerator(sql, userId, community, ctx.now());
    const { status } = parse(z.object({ status: z.enum(["open", "resolved"]).default("open") }), req.query);
    const rows = await sql`
      SELECT ${caseColumns(sql, userId, ctx.now())} ${caseFrom(sql)}
      WHERE mc.community_id = ${community.id} AND mc.status = ${status}
      ${status === "open" ? sql`ORDER BY mc.severity DESC, mc.opened_at ASC` : sql`ORDER BY mc.resolved_at DESC`}
      LIMIT 100`;
    return { data: rows.map((r) => withSignedPhotos(r)) };
  });

  async function loadCaseForModerator(userId: string, caseId: string) {
    const [c] = await sql<{ community_id: string; slug: string; status: string; target_type: string; target_id: string; target_user_id: string; auto_hidden: boolean }[]>`
      SELECT mc.community_id, c.slug, mc.status, mc.target_type, mc.target_id, mc.target_user_id, mc.auto_hidden
      FROM moderation_cases mc JOIN communities c ON c.id = mc.community_id WHERE mc.id = ${caseId}`;
    if (!c) throw notFound("That case");
    const community = await getCommunity(sql, c.slug);
    await requireModerator(sql, userId, community, ctx.now());
    return { ...c, community };
  }

  // Case detail: the content, every report (reporters stay anonymous), and the person's record here.
  app.get<{ Params: { id: string } }>("/mod/cases/:id", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const c = await loadCaseForModerator(userId, id);
    const now = ctx.now();
    if (c.status === "open" && c.target_user_id !== userId) {
      await sql`INSERT INTO case_viewers (case_id, user_id, seen_at) VALUES (${id}, ${userId}, ${now})
                ON CONFLICT (case_id, user_id) DO UPDATE SET seen_at = EXCLUDED.seen_at`;
    }
    const [detail] = await sql`
      SELECT ${caseColumns(sql, userId, ctx.now())},
        (SELECT COALESCE(json_agg(json_build_object('reason', r.reason, 'details', r.details, 'createdAt', r.created_at) ORDER BY r.created_at), '[]')
           FROM reports r WHERE r.case_id = mc.id) AS reports,
        (SELECT COALESCE(json_agg(json_build_object('action', a.action, 'rule', ru.position, 'note', a.note, 'userMessage', a.user_message, 'createdAt', a.created_at,
                                                     'suggested', CASE WHEN a.suggested_action IS NULL THEN NULL ELSE json_build_object('action', a.suggested_action, 'hours', a.suggested_hours) END,
                                                     'removedPhotos', a.removed_photos, 'removedMedia', ${removedMediaJson(sql)}) ORDER BY a.created_at), '[]')
           FROM moderation_actions a LEFT JOIN community_rules ru ON ru.id = a.rule_id WHERE a.case_id = mc.id) AS actions,
        json_build_object(
          'voices', (SELECT count(*)::int FROM posts WHERE author_id = mc.target_user_id AND community_id = mc.community_id AND deleted_at IS NULL),
          'memberSince', (SELECT verified_at FROM memberships WHERE user_id = mc.target_user_id AND community_id = mc.community_id),
          'status', (SELECT status FROM memberships WHERE user_id = mc.target_user_id AND community_id = mc.community_id),
          'activeStrikes', (SELECT count(*)::int FROM sanctions WHERE user_id = mc.target_user_id AND community_id = mc.community_id
                              AND kind IN ('warning','suspension') AND revoked_at IS NULL AND starts_at > ${strikesSince(now)}),
          'suspendedUntil', (SELECT max(ends_at) FROM sanctions WHERE user_id = mc.target_user_id AND community_id = mc.community_id
                              AND kind = 'suspension' AND revoked_at IS NULL AND ends_at > ${now}),
          'pastDecisions', (SELECT COALESCE(json_agg(json_build_object('action', a.action, 'rule', ru.position, 'createdAt', a.created_at, 'removedPhotos', a.removed_photos,
                                                                         'overturned', ap.status = 'overturned') ORDER BY a.created_at DESC), '[]')
                              FROM moderation_actions a JOIN moderation_cases oc ON oc.id = a.case_id
                              LEFT JOIN community_rules ru ON ru.id = a.rule_id
                              LEFT JOIN appeals ap ON ap.action_id = a.id
                              WHERE oc.target_user_id = mc.target_user_id AND oc.community_id = mc.community_id
                                AND oc.id <> mc.id AND a.action <> 'no_action')
        ) AS history,
        (SELECT json_agg(json_build_object('position', position, 'title', title, 'banAtOnce', ban_at_once) ORDER BY position)
           FROM community_rules WHERE community_id = mc.community_id) AS rules
      ${caseFrom(sql)} WHERE mc.id = ${id}`;
    return { data: { ...withSignedPhotos(detail!), ladder: await ladderFor(sql, id, now) } };
  });

  /**
   * A decision on an open case (docs/08 §1.2). On a post case, warn/suspend/ban also remove the voice;
   * on an account case, any of them can take down the profile photo and banner.
   * The author is told which rule; the moderator stays anonymous; everything is audit-logged.
   */
  app.post<{ Params: { id: string } }>("/mod/cases/:id/actions", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const input = parse(modActionSchema, req.body);
    const c = await loadCaseForModerator(userId, id);
    if (c.status !== "open") throw new ApiError(422, "validation_failed", "This case has already been resolved.");
    if (c.target_user_id === userId) throw new ApiError(403, "forbidden", "Another moderator must handle reports about you.");
    if (input.action === "remove" && c.target_type !== "post") {
      if (!input.removePhotos.length) throw new ApiError(422, "validation_failed", "Choose which photo to remove.");
    }
    if (input.removePhotos.length) {
      if (c.target_type !== "user") throw new ApiError(422, "validation_failed", "Profile photos can only be removed on reports about an account.");
      // Profiles are shared by all of someone's communities, so only act on people who belong to this one.
      const [member] = await sql`SELECT 1 FROM memberships WHERE user_id = ${c.target_user_id} AND community_id = ${c.community_id}`;
      if (!member) throw new ApiError(422, "validation_failed", `This person isn't a member of ${c.community.short_name}.`);
    }
    let ruleId: string | null = null;
    let banAtOnce = false;
    if (input.rule !== undefined) {
      const [r] = await sql<{ id: string; ban_at_once: boolean }[]>`SELECT id, ban_at_once FROM community_rules WHERE community_id = ${c.community_id} AND position = ${input.rule}`;
      if (!r) throw new ApiError(422, "validation_failed", "That rule doesn't exist.", { fields: { rule: "That rule doesn't exist." } });
      ruleId = r.id;
      banAtOnce = r.ban_at_once;
    }

    const now = ctx.now();
    // Moderators decide, but a different penalty from the ladder's needs a reason, so people are treated alike.
    const suggested = input.action === "no_action" ? null : suggestedStep(await ladderFor(sql, id, now), banAtOnce);
    if (departsFromLadder(input, suggested) && !input.note) {
      const message = "Say why you're not using the suggested step.";
      throw new ApiError(422, "validation_failed", message, { fields: { note: message } });
    }
    const actionId = newId();
    await sql.begin(async (tx) => {
      const [stillOpen] = await tx`SELECT 1 FROM moderation_cases WHERE id = ${id} AND status = 'open' FOR UPDATE`;
      if (!stillOpen) throw new ApiError(422, "validation_failed", "This case has already been resolved.");
      await tx`
        INSERT INTO moderation_actions (id, case_id, moderator_id, action, rule_id, note, user_message, suggested_action, suggested_hours, created_at)
        VALUES (${actionId}, ${id}, ${userId}, ${input.action}, ${ruleId}, ${input.note || null}, ${input.userMessage || null},
                ${suggested?.action ?? null}, ${suggested?.hours ?? null}, ${now})`;

      let postBefore: string | null = null;
      if (c.target_type === "post") {
        const [p] = await tx<{ moderation_state: string }[]>`SELECT moderation_state FROM posts WHERE id = ${c.target_id} FOR UPDATE`;
        postBefore = p?.moderation_state ?? null;
        if (input.action === "no_action") {
          if (c.auto_hidden && postBefore === "hidden") await tx`UPDATE posts SET moderation_state = 'visible' WHERE id = ${c.target_id}`;
        } else {
          await tx`UPDATE posts SET moderation_state = 'removed' WHERE id = ${c.target_id}`;
        }
      }

      const removed = input.removePhotos.length
        ? await takeDownPhotos(tx, { userId: c.target_user_id, actionId, mediaIds: input.removePhotos }) : [];

      const sanction = { warn: "warning", suspend: "suspension", ban: "ban" }[input.action as "warn" | "suspend" | "ban"];
      if (sanction) {
        const endsAt = input.action === "suspend" ? new Date(now.getTime() + input.suspensionHours! * 3_600_000) : null;
        await tx`
          INSERT INTO sanctions (id, user_id, community_id, action_id, kind, starts_at, ends_at)
          VALUES (${newId()}, ${c.target_user_id}, ${c.community_id}, ${actionId}, ${sanction}, ${now}, ${endsAt})`;
      }
      if (input.action === "ban") {
        await tx`UPDATE memberships SET status = 'banned' WHERE user_id = ${c.target_user_id} AND community_id = ${c.community_id}`;
      }

      await tx`UPDATE moderation_cases SET status = 'resolved', resolved_at = ${now}, resolved_by = ${userId} WHERE id = ${id}`;
      await tx`DELETE FROM notifications WHERE case_id = ${id}`; // nothing left to look at
      await tx`DELETE FROM case_viewers WHERE case_id = ${id}`;
      if (input.action !== "no_action") {
        await notifyModeration(tx, {
          recipientId: c.target_user_id, communityId: c.community_id,
          postId: c.target_type === "post" ? c.target_id : null, actionId, now,
        });
      }
      await audit(tx, {
        actorId: userId, action: `case.${input.action}`, entityType: "moderation_case", entityId: id,
        before: { postState: postBefore }, after: { actionId, rule: input.rule ?? null, suspensionHours: input.suspensionHours ?? null, removedPhotos: removed }, now,
      });
    });
    return reply.status(201).send({ data: { id: actionId, action: input.action } });
  });
}
