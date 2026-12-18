import { Parser } from "htmlparser2";
import { extractLinks } from "@voiceap/shared";
import type { Queryable, Sql } from "../db/client.js";
import { newId } from "./ids.js";
import { filePath, newMediaKey, processLinkImage } from "./media.js";
import type { Storage } from "./storage.js";
import { cleanUrl, type WebFetcher } from "./web.js";

const FRESH_MS = 24 * 3_600_000;
const RETRY_MS = 5 * 60_000;
const MAX_ATTEMPTS = 3;
const BATCH = 5;
const UNUSED_MS = 24 * 3_600_000;

/** The card shown under a voice, for queries with `posts p`. Null until there's something to show. */
export const linkJson = (sql: Sql) => sql`
  (SELECT json_build_object('url', l.url, 'host', l.host, 'title', l.title, 'description', l.description,
                            'imageUrl', '/v1/media/' || l.image_key || '/link')
   FROM links l WHERE l.id = p.link_id AND l.title IS NOT NULL)`;

/** The first link in a voice, ready to fetch. */
export const firstLink = (body: string): string | null => {
  const href = extractLinks(body)[0];
  return href ? cleanUrl(href) : null;
};

/** Find or add a link. Pages are read again at most once a day, when someone shares them again. */
export async function saveLink(sql: Queryable, url: string, now: Date): Promise<string> {
  const stale = new Date(now.getTime() - FRESH_MS);
  const [l] = await sql<{ id: string }[]>`
    INSERT INTO links (id, url, host, fetch_after, created_at)
    VALUES (${newId()}, ${url}, ${new URL(url).hostname.replace(/^www\./, "")}, ${now}, ${now})
    ON CONFLICT (url) DO UPDATE SET
      fetch_after = CASE WHEN links.fetch_after IS NULL AND links.fetched_at < ${stale} THEN ${now}::timestamptz ELSE links.fetch_after END,
      attempts = CASE WHEN links.fetch_after IS NULL AND links.fetched_at < ${stale} THEN 0 ELSE links.attempts END
    RETURNING id`;
  return l!.id;
}

interface Preview { title: string; description: string | null; image: string | null }

// Invisible and text-direction characters can make a title read as something else.
const tidy = (s: string | undefined, max: number): string | null => {
  const t = (s ?? "").replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim();
  const chars = [...t];
  return !t ? null : chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : t;
};

/** Title, description and picture from a page's Open Graph tags, falling back to its ordinary ones. */
export function readPreview(page: { url: string; type: string; body: Buffer }): Preview | null {
  const charset = /charset=["']?([\w-]+)/i.exec(page.type)?.[1] ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(page.body.subarray(0, 2048).toString("latin1"))?.[1];
  let html: string;
  try { html = new TextDecoder(charset ?? "utf-8").decode(page.body); } catch { html = page.body.toString("utf8"); }

  const meta = new Map<string, string>();
  let title = "";
  let inTitle = false;
  let titleDone = false;
  const parser = new Parser({
    onopentag(name, a) {
      if (name === "title" && !titleDone) inTitle = true;
      if (name !== "meta") return;
      const key = (a.property ?? a.name ?? "").toLowerCase();
      if (key && a.content && !meta.has(key)) meta.set(key, a.content);
    },
    ontext(t) { if (inTitle && title.length < 1000) title += t; },
    onclosetag(name) { if (name === "title" && inTitle) { inTitle = false; titleDone = true; } },
  }, { decodeEntities: true });
  parser.end(html);

  const pick = (...keys: string[]) => keys.map((k) => meta.get(k)?.trim()).find(Boolean);
  const shown = tidy(pick("og:title", "twitter:title") ?? title, 200);
  if (!shown) return null;
  const image = pick("og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src");
  return {
    title: shown,
    description: tidy(pick("og:description", "twitter:description", "description"), 300),
    image: image && URL.canParse(image, page.url) ? new URL(image, page.url).href : null,
  };
}

/** Fetch one link and save what it says. Temporary problems are tried again a few minutes later. */
async function fetchLink(d: LinkDeps, l: { id: string; url: string; attempts: number }, now: Date): Promise<void> {
  const { sql, storage, web } = d;
  let newKey: string | null = null;
  try {
    const page = await web.get(l.url, { accept: "html" });
    const preview = page && readPreview(page);
    if (preview?.image) {
      // A missing or broken picture is no reason to lose the title.
      const picture = await web.get(preview.image, { accept: "image" }).catch(() => null);
      const data = picture && (await processLinkImage(picture.body));
      if (data) {
        newKey = newMediaKey();
        await storage.put(filePath(newKey, "link"), data);
      }
    }
    const [old] = await sql<{ old_key: string | null }[]>`
      UPDATE links l SET fetch_after = NULL, attempts = 0, fetched_at = ${now}, title = ${preview?.title ?? null},
        description = ${preview?.description ?? null}, image_key = ${newKey},
        host = ${page ? new URL(page.url).hostname.replace(/^www\./, "") : sql`l.host`}
      FROM (SELECT id, image_key AS old_key FROM links WHERE id = ${l.id} FOR UPDATE) before
      WHERE l.id = before.id RETURNING before.old_key`;
    const unused = old ? old.old_key : newKey; // the link itself may have been swept meanwhile
    if (unused) await storage.remove(filePath(unused, "link"));
  } catch (e) {
    if (newKey) await storage.remove(filePath(newKey, "link")).catch(() => {});
    if (l.attempts >= MAX_ATTEMPTS) await sql`UPDATE links SET fetch_after = NULL, fetched_at = ${now} WHERE id = ${l.id}`;
    else if ((e as { code?: string }).code === "ENOTFOUND") await sql`UPDATE links SET fetch_after = NULL, fetched_at = ${now} WHERE id = ${l.id}`;
  }
}

export interface LinkDeps { sql: Sql; storage: Storage; web: WebFetcher }

/**
 * Fetch links that are due (or just `only`). Claiming one moves its next try on, so two servers never
 * fetch it together and a crash only delays it.
 */
export async function fetchLinks(d: LinkDeps, now: Date, only?: string): Promise<number> {
  const due = await d.sql<{ id: string; url: string; attempts: number }[]>`
    UPDATE links SET attempts = attempts + 1, fetch_after = ${new Date(now.getTime() + RETRY_MS)}
    WHERE id IN (SELECT id FROM links WHERE fetch_after <= ${now} ${only ? d.sql`AND id = ${only}` : d.sql``}
                 ORDER BY fetch_after LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
    RETURNING id, url, attempts`;
  await Promise.all(due.map((l) => fetchLink(d, l, now)));
  return due.length;
}

/** Delete previews no voice uses any more (typed in Compose but never posted, or the voice was deleted). */
export async function sweepLinks(sql: Sql, storage: Storage, now: Date): Promise<number> {
  const rows = await sql<{ image_key: string | null }[]>`
    DELETE FROM links l WHERE l.created_at < ${new Date(now.getTime() - UNUSED_MS)}
      AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.link_id = l.id AND p.deleted_at IS NULL)
    RETURNING image_key`;
  for (const r of rows) if (r.image_key) await storage.remove(filePath(r.image_key, "link"));
  return rows.length;
}
