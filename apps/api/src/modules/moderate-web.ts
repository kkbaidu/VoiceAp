import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { loginSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError } from "../lib/errors.js";
import { findAccount } from "../lib/sign-in.js";
import { parse } from "../lib/validate.js";
import { WEB_HEADER, endWebSession, findWebSession, startWebSession, webToken } from "../lib/web-session.js";

const file = (name: string) => fileURLToPath(new URL(`../web/${name}`, import.meta.url));

// Built once, from the same shared rules and wording as the app.
let script: Promise<string> | undefined;
const buildScript = () => (script ??= build({
  entryPoints: [file("moderate.ts")], bundle: true, write: false, minify: true, format: "iife", target: "es2022", logLevel: "silent",
}).then((r) => r.outputFiles[0]!.text).catch((e) => { script = undefined; throw e; }));

// Only our own files. No inline code, and no turning text into HTML, so a voice can't run anything on this page.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; " +
  "form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'";

const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Moderation · VoiceAp</title>
<link rel="stylesheet" href="/moderate/style.css"><script src="/moderate/app.js" defer></script></head>
<body><div id="app"><p class="empty">Loading…</p></div><noscript><p class="empty">This page needs JavaScript.</p></noscript></body></html>`;

const send = (reply: FastifyReply, type: string, body: string) => reply
  .header("content-type", `${type}; charset=utf-8`)
  .header("content-security-policy", CSP)
  .header("x-content-type-options", "nosniff")
  .header("referrer-policy", "no-referrer")
  .header("cross-origin-opener-policy", "same-origin")
  .header("cross-origin-resource-policy", "same-origin")
  .header("x-robots-tag", "noindex")
  .header("cache-control", "no-store")
  .send(body);

/** The web page where moderators work at a desk (ADR-0019). Registered outside /v1; its data comes from the same endpoints as the app's. */
export function moderateWeb(app: FastifyInstance, ctx: Ctx) {
  const { sql, config } = ctx;

  app.get("/moderate", async (_req, reply) => send(reply, "text/html", HTML));
  app.get("/moderate/style.css", async (_req, reply) => send(reply, "text/css", await readFile(file("moderate.css"), "utf8")));
  app.get("/moderate/app.js", async (_req, reply) => send(reply, "text/javascript", await buildScript()));

  async function describe(userId: string, expiresAt: Date) {
    const [me] = await sql<{ handle: string; displayName: string; communities: { slug: string; shortName: string }[] | null }[]>`
      SELECT pr.handle, pr.display_name AS "displayName",
        (SELECT json_agg(json_build_object('slug', c.slug, 'shortName', c.short_name) ORDER BY c.name)
           FROM memberships m JOIN communities c ON c.id = m.community_id
           WHERE m.user_id = pr.user_id AND m.role IN ('moderator','admin') AND m.status = 'active'
             AND (m.expires_at IS NULL OR m.expires_at > ${ctx.now()})) AS communities
      FROM profiles pr WHERE pr.user_id = ${userId}`;
    if (!me?.communities) throw new ApiError(403, "forbidden", "Only moderators can use this page.");
    return { handle: me.handle, displayName: me.displayName, communities: me.communities, expiresAt };
  }
  const ours = (req: FastifyRequest) => {
    if (req.headers[WEB_HEADER] !== "1") throw new ApiError(403, "forbidden", "Use the moderator page to sign in.");
  };

  app.post("/moderate/session", async (req, reply) => {
    ours(req);
    const { email, password } = parse(loginSchema, req.body);
    const account = await findAccount(ctx, { email, password, ip: req.ip });
    if (account.deletedUntil) throw new ApiError(403, "account_deleted", "You deleted this account. To use it again, restore it in the app first.");
    const me = await describe(account.id, ctx.now()); // before starting a session: members without the role get none
    const d = { sql, config, now: ctx.now() };
    await endWebSession(d, reply, webToken(config, req));
    reply.removeHeader("set-cookie");
    me.expiresAt = await startWebSession(d, reply, account.id, req.headers["user-agent"]);
    return reply.status(201).send({ data: me });
  });

  app.get("/moderate/session", async (req) => {
    const token = webToken(config, req);
    const s = token && await findWebSession(sql, token, ctx.now());
    if (!s) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
    return { data: await describe(s.userId, s.expiresAt) };
  });

  app.delete("/moderate/session", async (req, reply) => {
    ours(req);
    await endWebSession({ sql, config, now: ctx.now() }, reply, webToken(config, req));
    return reply.status(204).send();
  });
}
