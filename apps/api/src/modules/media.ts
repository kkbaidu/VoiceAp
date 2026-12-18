import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { MEDIA_MAX_BYTES, mediaPurposeSchema, type MediaPurpose } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError, notFound } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { VARIANTS, filePath, newMediaKey, processImage, removeFiles, verifyMediaToken } from "../lib/media.js";
import { requireUnderUploadLimit } from "../lib/safety.js";
import { parse } from "../lib/validate.js";

const fileParams = z.object({ key: z.string().regex(/^[A-Za-z0-9_-]{32}$/), variant: z.enum(["feed", "full", "avatar", "banner", "link"]) });

export function mediaRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql, storage } = ctx;

  // Uploads are the raw image bytes. In their own scope, so other endpoints keep accepting JSON only.
  app.register(async (scope) => {
    scope.addContentTypeParser(["image/jpeg", "image/png", "image/webp"], { parseAs: "buffer" }, (_req, body, done) => done(null, body));

    scope.post("/media", {
      bodyLimit: MEDIA_MAX_BYTES,
      // Check who's asking before reading up to 10 MB from them.
      onRequest: async (req) => {
        const userId = await ctx.requireUser(req);
        const [member] = await sql`
          SELECT 1 FROM memberships WHERE user_id = ${userId} AND status = 'active' AND (expires_at IS NULL OR expires_at > ${ctx.now()}) LIMIT 1`;
        if (!member) throw new ApiError(403, "membership_required", "Verify that you belong to a community before adding photos.");
        await requireUnderUploadLimit(sql, userId, ctx.now());
      },
    }, async (req, reply) => {
      const userId = await ctx.requireUser(req);
      const { purpose } = parse(z.object({ purpose: mediaPurposeSchema }), req.query);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new ApiError(422, "validation_failed", "Use a JPEG, PNG or WebP photo.");
      const { width, height, files } = await processImage(req.body, purpose);
      const id = newId();
      const key = newMediaKey();
      try {
        for (const [variant, data] of Object.entries(files)) await storage.put(filePath(key, variant), data);
        await sql`
          INSERT INTO media (id, uploader_id, purpose, key, width, height, created_at)
          VALUES (${id}, ${userId}, ${purpose}, ${key}, ${width}, ${height}, ${ctx.now()})`;
      } catch (e) {
        await removeFiles(storage, [{ key, purpose }]).catch(() => {});
        throw e;
      }
      return reply.status(201).send({ data: { id, width, height } });
    });
  });

  /**
   * Image files. Apps load these without signing in (as a CDN will), so the random key is the protection.
   * A file is only served while it's in use: on a visible voice, or as someone's current avatar or banner.
   */
  app.get<{ Params: { key: string; variant: string }; Querystring: { token?: string } }>("/media/:key/:variant", async (req, reply) => {
    const parsed = fileParams.safeParse(req.params);
    if (!parsed.success) throw notFound("That photo");
    const { key, variant } = parsed.data;
    const signed = typeof req.query.token === "string" && verifyMediaToken(ctx.config.JWT_SECRET, key, req.query.token, ctx.now());
    if (variant === "link") {
      const [l] = await sql<{ live: boolean }[]>`
        SELECT EXISTS (SELECT 1 FROM posts p WHERE p.link_id = l.id AND p.deleted_at IS NULL AND p.moderation_state IN ('visible','limited')) AS live
        FROM links l WHERE l.image_key = ${key}`;
      if (!l || !(l.live || signed)) throw notFound("That picture");
      return file(reply, key, variant, l.live);
    }
    const [m] = await sql<{ purpose: MediaPurpose; live: boolean }[]>`
      SELECT me.purpose,
             (EXISTS (SELECT 1 FROM post_media pm JOIN posts p ON p.id = pm.post_id
                      WHERE pm.media_id = me.id AND p.deleted_at IS NULL AND p.moderation_state IN ('visible','limited'))
              OR EXISTS (SELECT 1 FROM profiles pr JOIN users u ON u.id = pr.user_id
                         WHERE me.id IN (pr.avatar_media_id, pr.banner_media_id) AND u.status = 'active')) AS live
      FROM media me WHERE me.key = ${key}`;
    if (!m || !VARIANTS[m.purpose].includes(variant) || !(m.live || signed)) throw notFound("That photo");
    return file(reply, key, variant, m.live);
  });

  async function file(reply: FastifyReply, key: string, variant: string, live: boolean) {
    const data = await storage.get(filePath(key, variant));
    if (!data) throw notFound("That photo");
    return reply
      .header("content-type", "image/webp")
      .header("x-content-type-options", "nosniff")
      // Short enough that a removed photo disappears soon; long enough to save data.
      .header("cache-control", live ? "private, max-age=3600" : "private, no-store")
      .send(data);
  }
}
