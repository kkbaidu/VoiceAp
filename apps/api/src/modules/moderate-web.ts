import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { loginSchema, webCodeSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import { ApiError } from "../lib/errors.js";
import { findModerator, sendModeratorCode } from "../lib/moderators.js";
import { findAccount } from "../lib/sign-in.js";
import { parse } from "../lib/validate.js";
import { WEB_HEADER, endWebSession, findWebSession, setCookie, startWebSession, webToken } from "../lib/web-session.js";
import { TRUST_DAYS, forgetDevice, isTrusted, trustDevice, useSignInCode } from "../lib/web-codes.js";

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

  async function moderator(userId: string) {
    const m = await findModerator(sql, userId, ctx.now());
    if (!m) throw new ApiError(403, "forbidden", "Only moderators can use this page.");
    return { all: m, me: { handle: m.handle, displayName: m.displayName, communities: m.communities } };
  }
  const ours = (req: FastifyRequest) => {
    if (req.headers[WEB_HEADER] !== "1") throw new ApiError(403, "forbidden", "Use the moderator page to sign in.");
  };
  const codes = () => ({ sql, secret: config.OTP_SECRET, now: ctx.now() });

  async function enter(req: FastifyRequest, reply: FastifyReply, userId: string, trusted: boolean) {
    const { me } = await moderator(userId); // before starting a session: people without the role get none
    const old = webToken(config, req);
    if (old) await endWebSession(sql, old, ctx.now());
    const expiresAt = await startWebSession({ sql, config, now: ctx.now() }, reply, userId, req.headers["user-agent"]);
    return reply.status(201).send({ data: { ...me, expiresAt, trusted } });
  }

  // Step 1: the password. On a computer they trust, that's all. Anywhere else, we email a code.
  app.post("/moderate/session", async (req, reply) => {
    ours(req);
    const { email, password } = parse(loginSchema, req.body);
    const account = await findAccount(ctx, { email, password, ip: req.ip });
    if (account.deletedUntil) throw new ApiError(403, "account_deleted", "You deleted this account. To use it again, restore it in the app first.");
    const { all, me } = await moderator(account.id);
    if (await isTrusted(sql, account.id, webToken(config, req, "trust"), ctx.now())) return enter(req, reply, account.id, true);
    const sent = await sendModeratorCode(ctx, req.log, account.id, all, `sign in to the VoiceAp ${me.communities[0]!.shortName} moderator page`);
    return reply.status(202).send({ data: sent });
  });

  // Step 2: the code.
  app.post("/moderate/session/code", async (req, reply) => {
    ours(req);
    const { ticket, code, trust } = parse(webCodeSchema, req.body);
    const userId = await useSignInCode(codes(), { ticket, code });
    await moderator(userId);
    if (trust) setCookie(reply, config, "trust", await trustDevice(sql, userId, ctx.now()), TRUST_DAYS * 86_400);
    return enter(req, reply, userId, trust);
  });

  app.get("/moderate/session", async (req) => {
    const token = webToken(config, req);
    const s = token && await findWebSession(sql, token, ctx.now());
    if (!s) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
    const { me } = await moderator(s.userId);
    return { data: { ...me, expiresAt: s.expiresAt, trusted: await isTrusted(sql, s.userId, webToken(config, req, "trust"), ctx.now()) } };
  });

  // `?forget=true` also stops trusting this computer.
  app.delete<{ Querystring: { forget?: string } }>("/moderate/session", async (req, reply) => {
    ours(req);
    const token = webToken(config, req);
    if (token) await endWebSession(sql, token, ctx.now());
    setCookie(reply, config, "web", "", 0);
    if (req.query.forget === "true") {
      const trust = webToken(config, req, "trust");
      if (trust) await forgetDevice(sql, trust);
      setCookie(reply, config, "trust", "", 0);
    }
    return reply.status(204).send();
  });
}
