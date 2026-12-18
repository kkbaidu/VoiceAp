import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { config, setupTestEnv, signup, ugMember } from "./helpers.js";

const PASSWORD = "correct horse battery";
const OURS = { "x-voiceap-web": "1" };

describe("the web page for moderators", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE", url: string, headers: Record<string, string> = {}, payload?: unknown) =>
    env.app.inject({ method, url, headers, payload: payload as object });
  const moderator = async () => {
    const m = await ugMember(env);
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${m.id}`;
    return m;
  };
  const signIn = (handle: string, password = PASSWORD, headers: Record<string, string> = OURS) =>
    req("POST", "/moderate/session", headers, { email: `${handle}@gmail.com`, password });
  /** Headers our page sends once signed in. */
  const desk = async (handle: string) => {
    const r = await signIn(handle);
    expect(r.statusCode, r.body).toBe(201);
    return { ...OURS, cookie: String(r.headers["set-cookie"]).split(";")[0]! };
  };
  const QUEUE = "/v1/communities/ug/mod/cases";

  it("serves a page that can only run our own script", async () => {
    for (const [url, type] of [["/moderate", "text/html"], ["/moderate/app.js", "text/javascript"], ["/moderate/style.css", "text/css"]] as const) {
      const r = await req("GET", url);
      expect(r.statusCode, url).toBe(200);
      expect(r.headers["content-type"]).toContain(type);
      expect(r.headers["cache-control"]).toBe("no-store");
      const csp = String(r.headers["content-security-policy"]);
      expect(csp).toContain("script-src 'self';");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("unsafe");
    }
    expect((await req("GET", "/moderate")).body).not.toMatch(/<script(?![^>]*src=)/);
    expect((await req("GET", "/moderate/app.js")).body).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
  });

  it("signs a moderator in with a cookie scripts can't read", async () => {
    const m = await moderator();
    const r = await signIn(m.handle);
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().data).toMatchObject({ handle: m.handle, communities: [{ slug: "ug", shortName: "UG" }] });
    const cookie = String(r.headers["set-cookie"]);
    expect(cookie).toMatch(/^__Host-voiceap_web=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Secure$/);
    expect(r.body).not.toContain(cookie.split(/[=;]/)[1]);

    const auth = { ...OURS, cookie: cookie.split(";")[0]! };
    expect((await req("GET", "/moderate/session", auth)).json().data.handle).toBe(m.handle);
    expect((await req("GET", QUEUE, auth)).statusCode).toBe(200);
  });

  it("drops only the Secure parts on a local http server", async () => {
    const m = await moderator();
    const local = buildApp({ config: { ...config, PUBLIC_URL: "http://localhost:3100" }, sql: env.sql, mailer: env.mailer, storage: env.storage, web: env.web });
    const r = await local.inject({ method: "POST", url: "/moderate/session", headers: OURS, payload: { email: `${m.handle}@gmail.com`, password: PASSWORD } });
    expect(String(r.headers["set-cookie"])).toMatch(/^voiceap_web=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict$/);
    await local.close();
  });

  it("turns away wrong passwords, members, people banned or lapsed, and deleted accounts", async () => {
    const [mod, member, outsider] = [await moderator(), await ugMember(env), await signup(env)];
    const wrong = await signIn(mod.handle, "not the password");
    expect(wrong.statusCode).toBe(401);
    expect((await signIn("nobody_here")).json().error.message).toBe(wrong.json().error.message);
    for (const who of [member, outsider]) {
      const r = await signIn(who.handle);
      expect(r.statusCode).toBe(403);
      expect(r.json().error.message).toBe("Only moderators can use this page.");
      expect(r.headers["set-cookie"]).toBeUndefined();
    }
    await env.sql`UPDATE memberships SET status = 'banned' WHERE user_id = ${mod.id}`;
    expect((await signIn(mod.handle)).statusCode).toBe(403);
    await env.sql`UPDATE memberships SET status = 'active', expires_at = now() - interval '1 day' WHERE user_id = ${mod.id}`;
    expect((await signIn(mod.handle)).statusCode).toBe(403);
    await env.sql`UPDATE users SET status = 'deleted', deleted_at = now() WHERE id = ${mod.id}`;
    expect((await signIn(mod.handle)).json().error.code).toBe("account_deleted");
    expect((await env.sql`SELECT 1 FROM sessions WHERE kind = 'web'`).length).toBe(0);
  });

  it("shares the app's limit on wrong passwords", async () => {
    const m = await moderator();
    for (let i = 0; i < 5; i++) await signIn(m.handle, "wrong one");
    for (let i = 0; i < 5; i++) await req("POST", "/v1/auth/login", {}, { email: `${m.handle}@gmail.com`, password: "wrong one" });
    expect((await signIn(m.handle)).statusCode).toBe(429);
  });

  it("ignores the cookie when another site makes the request", async () => {
    const m = await moderator();
    const { cookie } = await desk(m.handle);
    expect((await req("GET", QUEUE, { cookie })).statusCode).toBe(401);
    expect((await req("GET", "/moderate/session", { cookie })).statusCode).toBe(401);
    expect((await req("DELETE", "/moderate/session", { cookie })).statusCode).toBe(403);
    expect((await signIn(m.handle, PASSWORD, {})).statusCode).toBe(403);
    expect((await req("GET", QUEUE, { ...OURS, cookie })).statusCode).toBe(200); // still signed in
  });

  it("only works on moderator endpoints", async () => {
    const m = await moderator();
    const auth = await desk(m.handle);
    for (const url of ["/v1/communities/ug/mod/cases", "/v1/communities/ug/mod/appeals", "/v1/communities/ug/mod/terms"]) {
      expect((await req("GET", url, auth)).statusCode, url).toBe(200);
    }
    for (const url of ["/v1/me", "/v1/me/memberships", "/v1/notifications", "/v1/communities/ug/timeline/latest"]) {
      expect((await req("GET", url, auth)).statusCode, url).toBe(401);
    }
    expect((await req("POST", "/v1/communities/ug/posts", auth, { body: "Posted from a stolen cookie" })).statusCode).toBe(401);
    expect((await req("POST", "/v1/reports", auth, {})).statusCode).toBe(401);
  });

  it("can't be turned into an app session, or the other way round", async () => {
    const m = await moderator();
    const token = (await desk(m.handle)).cookie.split("=")[1]!;
    expect((await req("POST", "/v1/auth/refresh", {}, { refreshToken: token })).statusCode).toBe(401);
    expect((await req("GET", QUEUE, { ...OURS, cookie: `__Host-voiceap_web=${m.refreshToken}` })).statusCode).toBe(401);
    expect((await req("POST", "/v1/auth/refresh", {}, { refreshToken: m.refreshToken })).statusCode).toBe(200);
  });

  it("ends after 8 hours, on sign out, and when signing in again", async () => {
    const m = await moderator();
    const first = await desk(m.handle);
    const again = await signIn(m.handle, PASSWORD, first);
    const second = { ...OURS, cookie: String(again.headers["set-cookie"]).split(";")[0]! };
    expect((await req("GET", QUEUE, first)).statusCode).toBe(401);
    expect((await req("GET", QUEUE, second)).statusCode).toBe(200);

    const out = await req("DELETE", "/moderate/session", second);
    expect(out.statusCode).toBe(204);
    expect(String(out.headers["set-cookie"])).toMatch(/^__Host-voiceap_web=; .*Max-Age=0$/);
    expect((await req("GET", QUEUE, second)).statusCode).toBe(401);
    expect((await req("GET", "/v1/me", m.auth)).statusCode).toBe(200); // the app stays signed in

    const third = await desk(m.handle);
    env.clock.now = new Date(env.clock.now.getTime() + 8 * 3_600_000 - 1000);
    expect((await req("GET", QUEUE, third)).statusCode).toBe(200);
    env.clock.now = new Date(env.clock.now.getTime() + 2000);
    expect((await req("GET", QUEUE, third)).statusCode).toBe(401);
  });

  it("stops at once for someone who is no longer a moderator, or was suspended", async () => {
    const m = await moderator();
    const auth = await desk(m.handle);
    await env.sql`UPDATE memberships SET role = 'member' WHERE user_id = ${m.id}`;
    expect((await req("GET", QUEUE, auth)).statusCode).toBe(403);
    expect((await req("GET", "/moderate/session", auth)).statusCode).toBe(403);
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${m.id}`;
    await env.sql`UPDATE users SET status = 'suspended' WHERE id = ${m.id}`;
    expect((await req("GET", QUEUE, auth)).statusCode).toBe(401);
  });

  it("lets a moderator decide a case, under the same rules as the app", async () => {
    const [m, author, reporter] = [await moderator(), await ugMember(env), await ugMember(env)];
    const post = (await req("POST", "/v1/communities/ug/posts", author.auth, { body: "Buy my notes" })).json().data;
    await req("POST", "/v1/reports", reporter.auth, { community: "ug", targetType: "post", targetId: post.id, reason: "spam" });
    const auth = await desk(m.handle);
    const [c] = (await req("GET", QUEUE, auth)).json().data;
    const decide = (extra: object) => req("POST", `/v1/mod/cases/${c.id}/actions`, auth, { action: "ban", rule: 7, ...extra });
    expect((await decide({})).json().error.details.fields.note).toBeTruthy(); // harsher than suggested, no reason
    expect((await decide({ note: "Third account doing this" })).statusCode).toBe(201);
    const [a] = await env.sql`SELECT actor_id FROM audit_log WHERE action = 'case.ban'`;
    expect(a!.actor_id).toBe(m.id);
  });
});
