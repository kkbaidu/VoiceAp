import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { splitEntities } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError, notFound } from "../lib/errors.js";
import { mediaJson } from "../lib/media.js";
import { canShare, loadPostForMember } from "./posts.js";
import { parse } from "../lib/validate.js";

const idParams = z.object({ id: z.uuid("Not a valid id") });
const CARD = new URL("../../assets/share-card.png", import.meta.url);

export function shareRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  // The public link for a voice. Everyone gets the same one, so it doesn't show who shared it.
  app.post<{ Params: { id: string } }>("/posts/:id/share", async (req) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    await loadPostForMember(ctx, userId, id);
    const [p] = await sql<{ share_key: string }[]>`
      UPDATE posts p SET share_key = COALESCE(p.share_key, ${randomBytes(16).toString("base64url")})
      FROM profiles pr WHERE p.id = ${id} AND pr.user_id = p.author_id AND ${canShare(sql)}
      RETURNING p.share_key`;
    if (!p) throw new ApiError(403, "sharing_off", "This voice is for UG members only.");
    return { data: { url: `${ctx.config.PUBLIC_URL}/s/${p.share_key}` } };
  });

  // The author makes one voice members-only. For good: a link that came back to life would surprise them.
  app.delete<{ Params: { id: string } }>("/posts/:id/share", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { id } = parse(idParams, req.params);
    const [p] = await sql`
      UPDATE posts SET shareable = false, share_key = NULL
      WHERE id = ${id} AND author_id = ${userId} AND kind <> 'revoice' AND deleted_at IS NULL RETURNING id`;
    if (!p) throw notFound("That voice");
    return reply.status(204).send();
  });
}

interface Shared {
  id: string; body: string; kind: string; createdAt: Date; handle: string; displayName: string; avatarUrl: string | null;
  affiliation: string | null; community: string; media: { url: string; width: number; height: number; alt: string | null }[];
}

/** Web pages for people without the app. Registered outside /v1. */
export function sharePages(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;
  const origin = ctx.config.PUBLIC_URL;

  app.get("/share-card.png", async (_req, reply) =>
    reply.header("content-type", "image/png").header("cache-control", "public, max-age=86400").send(await readFile(CARD)));

  app.get<{ Params: { key: string } }>("/s/:key", async (req, reply) => {
    const { key } = req.params;
    const [p] = /^[A-Za-z0-9_-]{22}$/.test(key) ? await sql<Shared[]>`
      SELECT p.id, p.body, p.kind, p.created_at AS "createdAt", pr.handle, pr.display_name AS "displayName", pr.avatar_url AS "avatarUrl",
             m.affiliation, c.short_name AS community, ${mediaJson(sql)} AS media
      FROM posts p JOIN profiles pr ON pr.user_id = p.author_id JOIN users u ON u.id = p.author_id
      JOIN communities c ON c.id = p.community_id
      LEFT JOIN memberships m ON m.user_id = p.author_id AND m.community_id = p.community_id
      WHERE p.share_key = ${key} AND u.status = 'active' AND ${canShare(sql)}` : [];
    // One answer for deleted, removed, switched off and never existed: which one it was is nobody's business.
    if (!p) {
      return send(reply.status(404), page({
        title: "This voice isn't available", head: "",
        main: `<h1>This voice isn't available</h1><p class="muted">It may have been deleted, or its author only shares it with members.</p>`,
      }));
    }
    const photos = p.media.length ? `${p.media.length} ${p.media.length === 1 ? "photo" : "photos"}` : "";
    const title = `${p.displayName} (@${p.handle}) on VoiceAp ${p.community}`;
    const text = p.body.replace(/\s+/g, " ").trim() || photos;
    const url = `${origin}/s/${key}`;
    const og: [string, string][] = [
      ["og:type", "article"], ["og:site_name", `VoiceAp ${p.community}`], ["og:title", title], ["og:description", text], ["og:url", url],
      ["og:image", `${origin}/share-card.png`], ["og:image:width", "1200"], ["og:image:height", "630"], ["og:image:alt", `VoiceAp ${p.community}`],
      ["twitter:card", "summary_large_image"],
    ];
    const badge = p.affiliation === "student" ? "Student" : p.affiliation === "staff" ? "Staff" : "";
    const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(p.createdAt); // Ghana is on UTC
    return send(reply, page({
      title,
      head: `<meta name="description" content="${esc(text)}">${og.map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join("")}`,
      main: `<article>
<header>${p.avatarUrl ? `<img class="avatar" src="${esc(p.avatarUrl)}" alt="">` : `<span class="avatar" aria-hidden="true">${esc([...p.displayName][0] ?? "")}</span>`}
<div><strong>${esc(p.displayName)}</strong>${badge ? ` <span class="badge">${badge}</span>` : ""}<br><span class="muted">@${esc(p.handle)}</span></div></header>
${p.body ? `<p class="body">${richText(p.body)}</p>` : ""}
${p.media.map((m) => `<img class="photo" src="${esc(m.url)}" width="${m.width}" height="${m.height}" alt="${esc(m.alt ?? "Photo, no description")}">`).join("")}
${p.kind === "quote" ? `<p class="note">Quotes a voice that members can see in the app.</p>` : ""}
<time class="muted" datetime="${p.createdAt.toISOString()}">${when}</time>
</article>
<a class="button" href="voiceap://post/${p.id}">Open in VoiceAp</a>
<p class="muted">VoiceAp ${esc(p.community)} is for verified members of the University of Ghana. Replies and everything else are in the app.</p>`,
    }));
  });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Links work; hashtags and mentions stay plain text, since they lead to members-only pages. */
const richText = (body: string) => splitEntities(body).map((p) =>
  p.link && URL.canParse(p.link) ? `<a href="${esc(p.link)}" rel="noopener noreferrer nofollow ugc">${esc(p.text)}</a>` : esc(p.text)).join("");

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--ink:#0f172a;--muted:#475569;--line:#e2e8f0;--primary:#2F4A75;--on:#fff;--link:#2F4A75;--gold:#8a6d33}
@media (prefers-color-scheme:dark){:root{--bg:#0b1220;--ink:#f1f5f9;--muted:#9aa8bd;--line:#22304a;--primary:#9db4da;--on:#0b1220;--link:#9db4da;--gold:#d8bd85}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:560px;margin:0 auto;padding:24px 20px 48px}
.brand{font-size:20px;font-weight:800;margin:0 0 24px}.brand b{color:var(--gold)}
article{border:1px solid var(--line);border-radius:16px;padding:18px;margin-bottom:20px}
header{display:flex;gap:12px;align-items:center;line-height:1.35;overflow-wrap:anywhere}
.avatar{flex:none;width:48px;height:48px;border-radius:50%;object-fit:cover;background:var(--primary);color:var(--on);display:grid;place-items:center;font-weight:700;font-size:20px}
.badge{font-size:13px;font-weight:600;color:var(--gold);border:1px solid;border-radius:6px;padding:0 6px;white-space:nowrap}
.body{font-size:20px;white-space:pre-wrap;overflow-wrap:anywhere;margin:14px 0}
.photo{display:block;width:100%;height:auto;border-radius:12px;margin:12px 0}
.note{border:1px solid var(--line);border-radius:12px;padding:12px;color:var(--muted);font-size:15px}
.muted{color:var(--muted);font-size:15px}
a{color:var(--link)}
.button{display:block;text-align:center;background:var(--primary);color:var(--on);text-decoration:none;font-weight:700;border-radius:999px;padding:13px}
h1{font-size:24px;line-height:1.25}`;
// Only our own stylesheet and images: even if something slipped through escaping, no script can run.
const CSP = `default-src 'none'; img-src 'self'; style-src 'sha256-${createHash("sha256").update(CSS).digest("base64")}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

const page = (a: { title: string; head: string; main: string }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(a.title)}</title>${a.head}<style>${CSS}</style></head>
<body><main><p class="brand">VoiceAp <b>UG</b></p>${a.main}</main></body></html>`;

const send = (reply: FastifyReply, html: string) => reply
  .header("content-type", "text/html; charset=utf-8")
  .header("content-security-policy", CSP)
  .header("x-content-type-options", "nosniff")
  .header("referrer-policy", "no-referrer")
  .header("x-robots-tag", "noindex") // shared with people, not with search engines
  .header("cache-control", "no-store") // turning sharing off works at once
  .send(html);
