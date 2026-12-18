import { randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Config } from "../config.js";
import type { Sql } from "../db/client.js";
import { sha256 } from "./crypto.js";
import { newId } from "./ids.js";

/** Long enough for a shift, short enough for a shared computer. */
export const WEB_SESSION_MS = 8 * 3_600_000;
/** Our page sends this on every request. Other sites can't, so they can't use someone's cookie. */
export const WEB_HEADER = "x-voiceap-web";

const secure = (c: Config) => c.PUBLIC_URL.startsWith("https:");
type Cookie = "web" | "trust";
/** The __Host- prefix makes browsers refuse a cookie set by another subdomain or without https. */
const cookieName = (c: Config, which: Cookie) => `${secure(c) ? "__Host-" : ""}voiceap_${which}`;
/** Without `maxAge` (seconds) the cookie goes when the browser closes. */
export const setCookie = (reply: FastifyReply, c: Config, which: Cookie, value: string, maxAge?: number) =>
  reply.header("set-cookie", `${cookieName(c, which)}=${value}; Path=/; HttpOnly; SameSite=Strict${secure(c) ? "; Secure" : ""}${maxAge === undefined ? "" : `; Max-Age=${maxAge}`}`);

/** The token in a cookie, if this request came from our own page. */
export function webToken(c: Config, req: FastifyRequest, which: Cookie = "web"): string | null {
  if (req.headers[WEB_HEADER] !== "1") return null;
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (part.slice(0, i).trim() === cookieName(c, which)) return part.slice(i + 1).trim() || null;
  }
  return null;
}

export async function findWebSession(sql: Sql, token: string, now: Date): Promise<{ userId: string; sessionId: string; expiresAt: Date } | null> {
  const [s] = await sql<{ userId: string; sessionId: string; expiresAt: Date }[]>`
    SELECT s.user_id AS "userId", s.id AS "sessionId", s.expires_at AS "expiresAt" FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.refresh_token_hash = ${sha256(token)} AND s.kind = 'web' AND s.revoked_at IS NULL AND s.expires_at > ${now} AND u.status = 'active'`;
  return s ?? null;
}

export async function startWebSession(d: { sql: Sql; config: Config; now: Date }, reply: FastifyReply, userId: string, userAgent: string | undefined): Promise<Date> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(d.now.getTime() + WEB_SESSION_MS);
  await d.sql`INSERT INTO sessions (id, user_id, kind, refresh_token_hash, user_agent, expires_at)
              VALUES (${newId()}, ${userId}, 'web', ${sha256(token)}, ${userAgent ?? null}, ${expiresAt})`;
  setCookie(reply, d.config, "web", token);
  return expiresAt;
}

export const endWebSession = (sql: Sql, token: string, now: Date) =>
  sql`UPDATE sessions SET revoked_at = ${now} WHERE refresh_token_hash = ${sha256(token)} AND kind = 'web' AND revoked_at IS NULL`;
