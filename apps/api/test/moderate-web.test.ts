import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { sweepWebSignIns } from "../src/lib/web-codes.js";
import { codeFromMail, config, setupTestEnv, signup, ugMember } from "./helpers.js";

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
  const sendCode = (ticket: string, code: string, trust = false, headers: Record<string, string> = OURS) =>
    req("POST", "/moderate/session/code", headers, { ticket, code, trust });
  const mailed = (handle: string) => codeFromMail(env, `${handle}@st.ug.edu.gh`);
  const wrongOf = (code: string) => (code === "111111" ? "222222" : "111111");
  /** Password, then the emailed code. */
  const finish = async (handle: string, headers: Record<string, string> = OURS, trust = false) => {
    const r = await signIn(handle, PASSWORD, headers);
    expect(r.statusCode, r.body).toBe(202);
    const done = await sendCode(r.json().data.ticket, mailed(handle), trust, headers);
    expect(done.statusCode, done.body).toBe(201);
    return done;
  };
  const cookies = (r: { headers: Record<string, unknown> }) => ([r.headers["set-cookie"] ?? []].flat() as string[]);
  const cookieHeader = (r: { headers: Record<string, unknown> }) => ({ ...OURS, cookie: cookies(r).map((c) => c.split(";")[0]).join("; ") });
  /** Headers our page sends once signed in. */
  const desk = async (handle: string) => cookieHeader(await finish(handle));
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
    const r = await finish(m.handle);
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
    const first = await local.inject({ method: "POST", url: "/moderate/session", headers: OURS, payload: { email: `${m.handle}@gmail.com`, password: PASSWORD } });
    const r = await local.inject({ method: "POST", url: "/moderate/session/code", headers: OURS, payload: { ticket: first.json().data.ticket, code: mailed(m.handle) } });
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
    expect((await env.sql`SELECT 1 FROM web_sign_ins`).length).toBe(0);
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
    const second = cookieHeader(await finish(m.handle, first));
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

  describe("the emailed code", () => {
    const later = (ms: number) => { env.clock.now = new Date(env.clock.now.getTime() + ms); };
    const MINUTE = 60_000;

    it("goes to the verified UG email, and the password alone opens nothing", async () => {
      const m = await moderator();
      env.mailer.sent.length = 0;
      const r = await signIn(m.handle);
      expect(r.statusCode).toBe(202);
      expect(r.headers["set-cookie"]).toBeUndefined();
      expect(env.mailer.sent.map((x) => x.to)).toEqual([`${m.handle}@st.ug.edu.gh`]);
      const { ticket, sentTo } = r.json().data;
      expect(sentTo).toBe(`${m.handle[0]}•••@st.ug.edu.gh`);
      expect(r.body).not.toContain(mailed(m.handle));
      const [row] = await env.sql`SELECT * FROM web_sign_ins`;
      expect(JSON.stringify(row)).not.toContain(mailed(m.handle));
      expect(JSON.stringify(row)).not.toContain(ticket);
      expect((await req("GET", QUEUE, { ...OURS, cookie: `__Host-voiceap_web=${ticket}` })).statusCode).toBe(401);
      expect((await sendCode(ticket, mailed(m.handle), false, {})).statusCode).toBe(403); // not from our page
    });

    it("works once, for 10 minutes", async () => {
      const m = await moderator();
      const { ticket } = (await signIn(m.handle)).json().data;
      const code = mailed(m.handle);
      expect((await sendCode(ticket, code)).statusCode).toBe(201);
      expect((await sendCode(ticket, code)).statusCode).toBe(410);
      const next = (await signIn(m.handle)).json().data.ticket;
      later(10 * MINUTE);
      expect((await sendCode(next, mailed(m.handle))).statusCode).toBe(410);
    });

    it("stops after five wrong tries, even sent at the same moment", async () => {
      const m = await moderator();
      const { ticket } = (await signIn(m.handle)).json().data;
      const code = mailed(m.handle);
      const tries = await Promise.all(Array.from({ length: 8 }, () => sendCode(ticket, wrongOf(code))));
      expect(tries.map((t) => t.statusCode).sort()).toEqual([410, 410, 410, 410, 422, 422, 422, 422]);
      expect((await sendCode(ticket, code)).statusCode).toBe(410);
    });

    it("accepts a late first email after a second was asked for, but not someone else's code", async () => {
      const [m, other] = [await moderator(), await moderator()];
      const { ticket: t1 } = (await signIn(m.handle)).json().data;
      const first = mailed(m.handle);
      const { ticket: t2 } = (await signIn(m.handle)).json().data;
      const { ticket: theirs } = (await signIn(other.handle)).json().data;
      if (first !== mailed(other.handle)) expect((await sendCode(theirs, first)).statusCode).toBe(422);
      expect((await sendCode(t2, first)).statusCode).toBe(201);
      expect((await sendCode(t1, first)).statusCode).toBe(410); // all of them are used up together
    });

    it("limits unused codes to 5 an hour and 10 a day; used ones don't count", async () => {
      const m = await moderator();
      for (let i = 0; i < 6; i++) await finish(m.handle);
      const burst = await Promise.all(Array.from({ length: 8 }, () => signIn(m.handle)));
      expect(burst.filter((r) => r.statusCode === 202)).toHaveLength(5);
      expect(burst.filter((r) => r.statusCode === 429)).toHaveLength(3);
      later(61 * MINUTE);
      for (let i = 0; i < 5; i++) expect((await signIn(m.handle)).statusCode).toBe(202);
      later(61 * MINUTE);
      expect((await signIn(m.handle)).json().error.message).toContain("today");
      later(24 * 60 * MINUTE);
      expect((await signIn(m.handle)).statusCode).toBe(202);
    });

    it("doesn't count a code that couldn't be sent", async () => {
      const m = await moderator();
      const send = env.mailer.send;
      env.mailer.send = async () => { throw new Error("mail server down"); };
      expect((await signIn(m.handle)).statusCode).toBe(503);
      env.mailer.send = send;
      expect((await env.sql`SELECT 1 FROM web_sign_ins`).length).toBe(0);
    });

    it("checks again at the second step that they're still a moderator", async () => {
      const m = await moderator();
      const { ticket } = (await signIn(m.handle)).json().data;
      await env.sql`UPDATE memberships SET role = 'member' WHERE user_id = ${m.id}`;
      const r = await sendCode(ticket, mailed(m.handle), true);
      expect(r.statusCode).toBe(403);
      expect(cookies(r)).toEqual([]);
    });

    it("needs a verified UG email to send to", async () => {
      const m = await moderator();
      await env.sql`UPDATE memberships SET verified_via_email_id = NULL WHERE user_id = ${m.id}`;
      const r = await signIn(m.handle);
      expect(r.statusCode).toBe(403);
      expect(r.json().error.message).toContain("no verified community email");
    });

    it("skips the code on a trusted computer for 30 days, for that person only", async () => {
      const [m, other] = [await moderator(), await moderator()];
      const r = await finish(m.handle, OURS, true);
      const trust = cookies(r).find((c) => c.includes("voiceap_trust"))!;
      expect(trust).toMatch(/^__Host-voiceap_trust=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Secure; Max-Age=2592000$/);
      expect(r.json().data.trusted).toBe(true);
      const trusted = { ...OURS, cookie: trust.split(";")[0]! };

      expect((await req("GET", QUEUE, trusted)).statusCode).toBe(401); // trust isn't a session
      expect((await signIn(m.handle, "wrong password", trusted)).statusCode).toBe(401);
      expect((await signIn(m.handle, PASSWORD, trusted)).statusCode).toBe(201);
      expect((await signIn(other.handle, PASSWORD, trusted)).statusCode).toBe(202);
      expect((await signIn(m.handle)).statusCode).toBe(202); // another computer
      later(30 * 24 * 60 * MINUTE);
      expect((await signIn(m.handle, PASSWORD, trusted)).statusCode).toBe(202);
    });

    it("stays trusted after signing out, unless they ask to forget it", async () => {
      const m = await moderator();
      const all = cookieHeader(await finish(m.handle, OURS, true));
      await req("DELETE", "/moderate/session", all);
      const back = await signIn(m.handle, PASSWORD, all);
      expect(back.statusCode).toBe(201);
      const gone = await req("DELETE", "/moderate/session?forget=true", all);
      expect(cookies(gone)).toHaveLength(2);
      expect((await signIn(m.handle, PASSWORD, all)).statusCode).toBe(202);
    });

    it("forgets trusted computers and waiting codes when the password is reset", async () => {
      const m = await moderator();
      const trusted = cookieHeader(await finish(m.handle, OURS, true));
      for (let i = 0; i < 5; i++) await signIn(m.handle); // a thief using up the limit
      const { statusCode } = await signIn(m.handle);
      expect(statusCode).toBe(429);
      await req("POST", "/v1/auth/password/forgot", {}, { email: `${m.handle}@gmail.com` });
      const password = "a brand new password";
      const reset = await req("POST", "/v1/auth/password/reset", {}, { email: `${m.handle}@gmail.com`, code: codeFromMail(env, `${m.handle}@gmail.com`), password });
      expect(reset.statusCode, reset.body).toBe(204);
      expect((await signIn(m.handle, password, trusted)).statusCode).toBe(202);
    });

    it("cleans up old codes and expired trust", async () => {
      const m = await moderator();
      await finish(m.handle, OURS, true);
      await sweepWebSignIns(env.sql, env.clock.now);
      expect((await env.sql`SELECT 1 FROM web_sign_ins`).length).toBe(1);
      later(31 * 24 * 60 * MINUTE);
      await sweepWebSignIns(env.sql, env.clock.now);
      expect((await env.sql`SELECT 1 FROM web_sign_ins UNION ALL SELECT 1 FROM web_trusted_devices`).length).toBe(0);
    });
  });
});
