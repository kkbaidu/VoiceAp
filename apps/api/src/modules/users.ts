import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Ctx } from "../app.js";
import { ApiError, notFound } from "../lib/errors.js";
import { parse } from "../lib/validate.js";
import { updateProfileSchema } from "@voiceap/shared";
import { claimMedia, mediaUrl } from "../lib/media.js";
import { deleteFiles } from "../lib/files.js";
import { notify, unnotify } from "../lib/notify.js";
import { isBlockedEitherWay, requireUnderFollowLimit } from "../lib/safety.js";

const idParams = z.object({ id: z.uuid("Not a valid id") });

export function userRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;
  const profileColumns = sql`
    p.handle, p.display_name AS "displayName", p.bio, p.avatar_url AS "avatarUrl", p.banner_url AS "bannerUrl",
    p.programme, p.hall, p.year,
    p.follower_count AS "followerCount", p.following_count AS "followingCount"`;

  app.get("/me", async (req) => {
    const userId = await ctx.requireUser(req);
    const [me] = await sql`
      SELECT u.id, u.login_email AS email, p.allow_sharing AS "allowSharing", ${profileColumns}
      FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.id = ${userId}`;
    return { data: me };
  });

  // Edit your own name, bio and optional campus details. The handle can't change here (it's in links and mentions).
  app.patch("/me/profile", async (req) => {
    const userId = await ctx.requireUser(req);
    const input = parse(updateProfileSchema, req.body);
    const set: Record<string, unknown> = {};
    if (input.displayName !== undefined) set.display_name = input.displayName;
    if (input.allowSharing !== undefined) set.allow_sharing = input.allowSharing;
    if (input.bio !== undefined) set.bio = input.bio;
    if (input.programme !== undefined) set.programme = input.programme;
    if (input.hall !== undefined) set.hall = input.hall;
    if (input.year !== undefined) set.year = input.year;
    const replaced = await sql.begin(async (tx) => {
      const [old] = await tx<{ avatar: string | null; banner: string | null }[]>`
        SELECT avatar_media_id AS avatar, banner_media_id AS banner FROM profiles WHERE user_id = ${userId} FOR UPDATE`;
      const gone: string[] = [];
      for (const [purpose, mediaId] of [["avatar", input.avatarMediaId], ["banner", input.bannerMediaId]] as const) {
        if (mediaId === undefined) continue;
        const m = mediaId ? await claimMedia(tx, { id: mediaId, userId, purpose, now: ctx.now() }) : null;
        set[`${purpose}_media_id`] = m?.id ?? null;
        set[`${purpose}_url`] = m ? mediaUrl(m.key, purpose) : null;
        if (old![purpose]) gone.push(old![purpose]!);
      }
      if (Object.keys(set).length) await tx`UPDATE profiles SET ${tx(set)} WHERE user_id = ${userId}`;
      return gone.length ? tx<{ key: string }[]>`DELETE FROM media WHERE id IN ${tx(gone)} RETURNING key` : [];
    });
    // The old photo is gone for good once the new one is saved.
    await deleteFiles(ctx, ctx.now(), replaced.map((r) => r.key)).catch((e) => req.log.error(e, "couldn't delete a replaced photo"));
    const [me] = await sql`
      SELECT u.id, u.login_email AS email, p.allow_sharing AS "allowSharing", ${profileColumns}
      FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.id = ${userId}`;
    return { data: me };
  });

  // Public profile. Never exposes emails; affiliation badges only for communities the viewer shares.
  app.get<{ Params: { handle: string } }>("/users/:handle", async (req) => {
    const viewer = await ctx.requireUser(req);
    const [user] = await sql`
      SELECT p.user_id AS id, ${profileColumns},
             EXISTS (SELECT 1 FROM follows WHERE follower_id = ${viewer} AND followee_id = p.user_id) AS "followedByViewer",
             EXISTS (SELECT 1 FROM blocks WHERE blocker_id = ${viewer} AND blocked_id = p.user_id) AS "blockedByViewer",
             EXISTS (SELECT 1 FROM blocks WHERE blocker_id = p.user_id AND blocked_id = ${viewer}) AS "blocksViewer",
             EXISTS (SELECT 1 FROM mutes WHERE muter_id = ${viewer} AND muted_id = p.user_id
                       AND (expires_at IS NULL OR expires_at > ${ctx.now()})) AS "mutedByViewer",
             COALESCE((
               SELECT json_agg(json_build_object('community', c.slug, 'affiliation', m.affiliation) ORDER BY c.slug)
               FROM memberships m JOIN communities c ON c.id = m.community_id
               WHERE m.user_id = p.user_id AND m.status = 'active'
                 AND m.community_id IN (SELECT community_id FROM memberships WHERE user_id = ${viewer} AND status = 'active')
             ), '[]') AS badges
      FROM profiles p JOIN users u ON u.id = p.user_id
      WHERE p.handle = ${req.params.handle} AND u.status = 'active'`;
    if (!user) throw notFound("That person");
    return { data: user };
  });

  app.post<{ Params: { id: string } }>("/users/:id/follow", async (req) => {
    const viewer = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    if (id === viewer) throw new ApiError(422, "validation_failed", "You can't follow yourself.");
    if (await isBlockedEitherWay(sql, viewer, id)) throw new ApiError(403, "blocked", "You can't follow this person.");
    await requireUnderFollowLimit(sql, viewer, ctx.now());
    await sql.begin(async (tx) => {
      const [target] = await tx`SELECT 1 FROM users WHERE id = ${id} AND status = 'active'`;
      if (!target) throw notFound("That person");
      const inserted = await tx`INSERT INTO follows (follower_id, followee_id, created_at) VALUES (${viewer}, ${id}, ${ctx.now()}) ON CONFLICT DO NOTHING RETURNING 1`;
      if (inserted.length) {
        await tx`UPDATE profiles SET follower_count = follower_count + 1 WHERE user_id = ${id}`;
        await tx`UPDATE profiles SET following_count = following_count + 1 WHERE user_id = ${viewer}`;
        await notify(tx, { recipientId: id, actorId: viewer, type: "follow", now: ctx.now() });
      }
    });
    return { data: { following: true } };
  });

  app.delete<{ Params: { id: string } }>("/users/:id/follow", async (req) => {
    const viewer = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await sql.begin(async (tx) => {
      const deleted = await tx`DELETE FROM follows WHERE follower_id = ${viewer} AND followee_id = ${id} RETURNING 1`;
      if (deleted.length) {
        await tx`UPDATE profiles SET follower_count = follower_count - 1 WHERE user_id = ${id}`;
        await tx`UPDATE profiles SET following_count = following_count - 1 WHERE user_id = ${viewer}`;
        await unnotify(tx, { actorId: viewer, type: "follow", recipientId: id });
      }
    });
    return { data: { following: false } };
  });
}
