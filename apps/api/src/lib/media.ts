import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import sharp from "sharp";
import { APPEAL_WINDOW_DAYS, type MediaPurpose } from "@voiceap/shared";
import type { Queryable, Sql } from "../db/client.js";
import { ApiError } from "./errors.js";
import type { Storage } from "./storage.js";

/** Small photos for feeds (students pay for data); the bigger one loads when opened. */
export const VARIANTS: Record<MediaPurpose, readonly string[]> = { post: ["feed", "full"], avatar: ["avatar"], banner: ["banner"] };
const MAX_PIXELS = 50_000_000;
const UNUSED_HOURS = 24;

const invalid = (message: string) => new ApiError(422, "validation_failed", message);

/**
 * Re-encode an upload. The real type comes from the bytes, not from what the client claims.
 * Writing new files drops all metadata, including the GPS position phones put in photos (docs/10).
 */
export async function processImage(input: Buffer, purpose: MediaPurpose) {
  const open = () => sharp(input, { limitInputPixels: MAX_PIXELS }).autoOrient();
  try {
    const { format } = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
    if (!["jpeg", "png", "webp"].includes(format ?? "")) throw invalid("Use a JPEG, PNG or WebP photo.");
    if (purpose === "post") {
      const full = await open().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
      const feed = await open().resize({ width: 800, height: 800, fit: "inside", withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
      return { width: full.info.width, height: full.info.height, files: { feed, full: full.data } as Record<string, Buffer> };
    }
    const [width, height] = purpose === "avatar" ? [400, 400] : [1500, 500];
    const data = await open().resize({ width, height, fit: "cover" }).webp({ quality: 80 }).toBuffer();
    return { width, height, files: { [purpose]: data } as Record<string, Buffer> };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw invalid("We couldn't read that photo. Try another one.");
  }
}

/**
 * A link's picture, in the shape of the card: wide ones are cropped, tall ones and logos
 * shown whole. Null if it's unreadable or only an icon.
 */
export async function processLinkImage(input: Buffer): Promise<Buffer | null> {
  try {
    const { format, width = 0, height = 0 } = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
    if (!["jpeg", "png", "webp", "gif"].includes(format ?? "") || width < 200 || height < 100) return null;
    return await sharp(input, { limitInputPixels: MAX_PIXELS }).autoOrient().flatten({ background: "#fff" })
      .resize({ width: 800, height: 420, fit: width / height < 1.3 ? "contain" : "cover", background: "#fff" }).webp({ quality: 72 }).toBuffer();
  } catch {
    return null;
  }
}

/** 192 random bits: knowing one photo's link tells you nothing about another's. */
export const newMediaKey = () => randomBytes(24).toString("base64url");
export const filePath = (key: string, variant: string) => `${key}/${variant}.webp`;
/** Relative, so the same data works on localhost, a phone on the same Wi-Fi, and later a CDN. */
export const mediaUrl = (key: string, variant: string) => `/v1/media/${key}/${variant}`;

/** A voice's photos in order, for queries with `posts p`. */
export const mediaJson = (sql: Sql) => sql`
  COALESCE((SELECT json_agg(json_build_object(
              'id', me.id, 'url', '/v1/media/' || me.key || '/feed', 'fullUrl', '/v1/media/' || me.key || '/full',
              'width', me.width, 'height', me.height, 'alt', me.alt_text) ORDER BY pm.position)
            FROM post_media pm JOIN media me ON me.id = pm.media_id WHERE pm.post_id = p.id), '[]'::json)`;

/** Photos a decision took off a profile, for queries with `moderation_actions a`. Empty once they're deleted for good. */
export const removedMediaJson = (sql: Sql) => sql`
  COALESCE((SELECT json_agg(json_build_object('id', me.id, 'purpose', me.purpose, 'url', '/v1/media/' || me.key || '/' || me.purpose) ORDER BY me.purpose)
            FROM moderation_action_media am JOIN media me ON me.id = am.media_id WHERE am.action_id = a.id), '[]'::json)`;

/** Claim unused uploads of your own, so one photo can't be used twice or by someone else. */
export async function claimMedia(tx: Queryable, a: { id: string; userId: string; purpose: MediaPurpose; alt?: string; now: Date }) {
  const [m] = await tx<{ id: string; key: string }[]>`
    UPDATE media SET attached_at = ${a.now}, alt_text = ${a.alt || null}
    WHERE id = ${a.id} AND uploader_id = ${a.userId} AND purpose = ${a.purpose} AND attached_at IS NULL
    RETURNING id, key`;
  if (!m) throw invalid("One of your photos is no longer available. Add it again.");
  return m;
}

export async function removeFiles(storage: Storage, rows: { key: string; purpose: MediaPurpose }[]) {
  for (const r of rows) for (const v of VARIANTS[r.purpose]) await storage.remove(filePath(r.key, v));
}

/** Delete uploads nobody used within a day (someone closed Compose, for example). Returns how many. */
export async function sweepUnusedMedia(sql: Sql, storage: Storage, now: Date): Promise<number> {
  const rows = await sql<{ key: string; purpose: MediaPurpose }[]>`
    DELETE FROM media WHERE attached_at IS NULL AND created_at < ${new Date(now.getTime() - UNUSED_HOURS * 3_600_000)}
    RETURNING key, purpose`;
  await removeFiles(storage, rows);
  return rows.length;
}

/**
 * Delete photos moderators removed, once they can't come back: the appeal window has closed, no appeal
 * is waiting, and the photo isn't in use again after an appeal.
 */
export async function sweepRemovedPhotos(sql: Sql, storage: Storage, now: Date): Promise<number> {
  const rows = await sql<{ key: string; purpose: MediaPurpose }[]>`
    DELETE FROM media me
    WHERE EXISTS (SELECT 1 FROM moderation_action_media am WHERE am.media_id = me.id)
      AND NOT EXISTS (SELECT 1 FROM profiles pr WHERE me.id IN (pr.avatar_media_id, pr.banner_media_id))
      AND NOT EXISTS (SELECT 1 FROM moderation_action_media am JOIN moderation_actions a ON a.id = am.action_id
                      LEFT JOIN appeals ap ON ap.action_id = a.id
                      WHERE am.media_id = me.id
                        AND (ap.status = 'open' OR a.created_at > ${new Date(now.getTime() - APPEAL_WINDOW_DAYS * 86_400_000)}))
    RETURNING key, purpose`;
  await removeFiles(storage, rows);
  return rows.length;
}

// ── Links for moderators ────────────────────────────────────────────────────
// Photos on hidden or removed voices stop loading for everyone. Moderators still have to see what
// was reported, so they get links signed for an hour.
const SIGNED_MS = 3_600_000;
const signature = (secret: string, key: string, expires: number) =>
  createHmac("sha256", secret).update(`media-view:${key}:${expires}`).digest("base64url");

export function verifyMediaToken(secret: string, key: string, token: string, now: Date): boolean {
  const [exp, sig] = token.split(".");
  const expires = Number(exp);
  if (!sig || !Number.isSafeInteger(expires) || expires < now.getTime()) return false;
  const want = Buffer.from(signature(secret, key, expires));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Sign every image link (`url`, `fullUrl`, `imageUrl`) in a case or appeal. Avatars on people are public already. */
export function signMediaLinks<T>(secret: string, value: T, now: Date): T {
  const expires = now.getTime() + SIGNED_MS;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v === null || typeof v !== "object" || v instanceof Date) return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => {
      if ((k === "url" || k === "fullUrl" || k === "imageUrl") && typeof x === "string" && x.startsWith("/v1/media/")) {
        const key = x.split("/")[3]!;
        return [k, `${x}?token=${expires}.${signature(secret, key, expires)}`];
      }
      return [k, walk(x)];
    }));
  };
  return walk(value) as T;
}
