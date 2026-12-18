import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { eraseClosedAccounts } from "../src/lib/accounts.js";
import { makeModerator, codeFromMail, config, setupTestEnv, signup, ugMember, verifyUg } from "./helpers.js";

type Auth = Record<string, string>;
const DAY = 86_400_000;
const OLD = "correct horse battery";
const NEW = "a brand new password";

describe("accounts", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "PATCH", url: string, auth: Auth = {}, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const login = (handle: string, password = OLD, extra = {}) => req("POST", "/v1/auth/login", {}, { email: `${handle}@gmail.com`, password, ...extra });
  const forgot = (email: string) => req("POST", "/v1/auth/password/forgot", {}, { email });
  const reset = (email: string, code: string, password = NEW) => req("POST", "/v1/auth/password/reset", {}, { email, code, password });
  const later = (ms: number) => { env.clock.now = new Date(env.clock.now.getTime() + ms); };
  const post = async (auth: Auth, body: string, extra = {}) => {
    const r = await req("POST", "/v1/communities/ug/posts", auth, { body, ...extra });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data;
  };
  const load = async (auth: Auth, id: string) => (await req("GET", `/v1/posts/${id}`, auth)).json().data;
  const close = async (auth: Auth) => expect((await req("POST", "/v1/me/delete", auth, { password: OLD })).statusCode).toBe(200);
  const erase = () => eraseClosedAccounts({ sql: env.sql, storage: env.storage, secret: config.OTP_SECRET }, env.clock.now);
  const tokens = (r: { json(): { data: { accessToken: string } } }) => ({ authorization: `Bearer ${r.json().data.accessToken}` });

  describe("forgotten password", () => {
    it("sets a new one with an emailed code, once, and signs out everywhere", async () => {
      const a = await signup(env);
      const email = `${a.handle}@gmail.com`;
      expect((await forgot(email.toUpperCase())).statusCode).toBe(202);
      const code = codeFromMail(env, email);
      expect((await reset(email, code, "short")).statusCode).toBe(422);
      expect((await reset(email, code)).statusCode).toBe(204);
      expect(env.mailer.sent.at(-1)!.subject).toBe("Your VoiceAp password was changed");
      expect((await req("GET", "/v1/me", a.auth)).statusCode).toBe(401);
      expect((await req("POST", "/v1/auth/refresh", {}, { refreshToken: a.refreshToken })).statusCode).toBe(401);
      expect((await login(a.handle)).statusCode).toBe(401);
      expect((await login(a.handle, NEW)).statusCode).toBe(200);
      expect((await reset(email, code, "another password")).statusCode).toBe(422);
    });

    it("doesn't reveal who has an account", async () => {
      const a = await signup(env);
      const known = `${a.handle}@gmail.com`;
      const unknown = "nobody@gmail.com";
      for (let i = 0; i < 6; i++) {
        const [x, y] = [await forgot(known), await forgot(unknown)];
        expect(x.statusCode).toBe(i < 5 ? 202 : 429);
        expect(y.statusCode).toBe(x.statusCode);
        expect(y.json()).toEqual(x.json());
      }
      expect(env.mailer.sent.some((m) => m.to === unknown)).toBe(false);
      const wrong = codeFromMail(env, known) === "000000" ? "111111" : "000000";
      expect((await reset(unknown, wrong)).json()).toEqual((await reset(known, wrong)).json());
      const rows = JSON.stringify(await env.sql`SELECT * FROM password_resets`);
      expect(rows).not.toContain("gmail");
    });

    it("stops guessing, across all running codes, and expires", async () => {
      const a = await signup(env);
      const email = `${a.handle}@gmail.com`;
      await forgot(email);
      const first = codeFromMail(env, email);
      await forgot(email);
      const second = codeFromMail(env, email);
      let guess = 0;
      const wrong = () => { let g; do g = String(guess++).padStart(6, "0"); while (g === first || g === second); return g; };
      for (let i = 0; i < 5; i++) expect((await reset(email, wrong())).statusCode).toBe(422);
      expect((await reset(email, first)).statusCode).toBe(422);
      expect((await reset(email, second)).statusCode).toBe(422);
      await forgot(email);
      later(11 * 60_000);
      expect((await reset(email, codeFromMail(env, email))).statusCode).toBe(422);
      expect((await login(a.handle)).statusCode).toBe(200);
    });
  });

  describe("deleting an account", () => {
    it("needs the password, then hides everything at once", async () => {
      const [a, b] = [await ugMember(env), await ugMember(env)];
      const theirs = await post(b.auth, "original");
      const reply = await post(a.auth, "a reply", { replyToId: theirs.id });
      await post(a.auth, "a quote", { quoteOfId: theirs.id });
      await req("POST", `/v1/posts/${theirs.id}/revoice`, a.auth);
      expect((await req("POST", "/v1/me/delete", a.auth, { password: "wrong" })).json().error.details.fields.password).toBeTruthy();
      expect(await load(b.auth, theirs.id)).toMatchObject({ replyCount: 1, quoteCount: 1, revoiceCount: 1 });

      await close(a.auth);
      expect(env.mailer.sent.at(-1)!.text).toContain("Sign in within 30 days");
      expect((await req("GET", "/v1/me", a.auth)).statusCode).toBe(401);
      expect((await req("GET", `/v1/users/${a.handle}`, b.auth)).statusCode).toBe(404);
      expect((await req("GET", `/v1/posts/${reply.id}`, b.auth)).statusCode).toBe(404);
      expect((await req("GET", `/v1/communities/ug/search?type=users&q=${a.handle}`, b.auth)).json().data.map((p: { handle: string }) => p.handle)).not.toContain(a.handle);
      expect((await req("GET", "/v1/communities/ug/timeline/latest", b.auth)).json().data).toHaveLength(1);
      expect((await req("GET", "/v1/notifications", b.auth)).json().data).toEqual([]);
      expect(await load(b.auth, theirs.id)).toMatchObject({ replyCount: 0, quoteCount: 0, revoiceCount: 0 });
    });

    it("comes back by signing in within 30 days, without voices deleted before", async () => {
      const [a, b] = [await ugMember(env), await ugMember(env)];
      const theirs = await post(b.auth, "original");
      const reply = await post(a.auth, "keep me", { replyToId: theirs.id });
      const old = await post(a.auth, "deleted earlier");
      await env.app.inject({ method: "DELETE", url: `/v1/posts/${old.id}`, headers: a.auth });
      later(1000);
      await close(a.auth);
      later(29 * DAY);
      expect(await erase()).toBe(0);
      expect((await login(a.handle, "wrong password")).json().error.code).toBe("invalid_credentials");
      const asked = await login(a.handle);
      expect(asked.statusCode).toBe(403);
      expect(asked.json().error.code).toBe("account_deleted");
      const auth = tokens(await login(a.handle, OLD, { restore: true }));
      expect((await load(auth, reply.id)).body).toBe("keep me");
      expect((await req("GET", `/v1/posts/${old.id}`, auth)).statusCode).toBe(404);
      expect((await load(auth, theirs.id)).replyCount).toBe(1);
      later(5 * DAY);
      expect(await erase()).toBe(0);
    });

    it("erases everything after 30 days, and leaves other people's things right", async () => {
      const [a, b] = [await ugMember(env), await ugMember(env)];
      const photo = await sharp({ create: { width: 300, height: 200, channels: 3, background: "red" } }).jpeg().toBuffer();
      const upload = async (purpose: string) => (await env.app.inject({ method: "POST", url: `/v1/media?purpose=${purpose}`, headers: { ...a.auth, "content-type": "image/jpeg" }, payload: photo })).json().data.id;
      await req("PATCH", "/v1/me/profile", a.auth, { avatarMediaId: await upload("avatar") });
      const mine = await post(a.auth, "mine", { media: [{ id: await upload("post") }] });
      const theirReply = await post(b.auth, "reply to you", { replyToId: mine.id });
      const theirQuote = await post(b.auth, "quoting you", { quoteOfId: mine.id });
      await req("POST", `/v1/posts/${mine.id}/revoice`, b.auth);
      await req("POST", `/v1/posts/${theirQuote.id}/like`, a.auth);
      await req("POST", `/v1/users/${b.id}/follow`, a.auth);
      await req("POST", `/v1/users/${a.id}/follow`, b.auth);
      await req("POST", "/v1/reports", a.auth, { targetType: "post", targetId: theirQuote.id, reason: "spam", details: "please look" });
      expect(env.storage.files.size).toBe(3);

      await close(a.auth);
      later(31 * DAY);
      expect((await login(a.handle, OLD, { restore: true })).statusCode).toBe(401);
      expect(await erase()).toBe(1);
      expect(env.storage.files.size).toBe(0);
      const bAuth = tokens(await login(b.handle));
      expect((await load(bAuth, theirQuote.id))).toMatchObject({ body: "quoting you", quoted: null, likeCount: 0 });
      expect((await load(bAuth, theirReply.id)).body).toBe("reply to you");
      expect((await req("GET", "/v1/me", bAuth)).json().data).toMatchObject({ followerCount: 0, followingCount: 0 });
      expect(await env.sql`SELECT reporter_id, details FROM reports`).toEqual([{ reporter_id: null, details: "please look" }]);
      for (const t of ["user_emails", "sessions", "media", "memberships"]) {
        const col = t === "media" ? "uploader_id" : "user_id";
        expect(await env.sql`SELECT 1 FROM ${env.sql(t)} WHERE ${env.sql(col)} = ${a.id}`, t).toHaveLength(0);
      }
      // The email and handle are free again, with a clean start.
      const again = await ugMember(env, a.handle);
      expect((await post(again.auth, "hello again")).author.handle).toBe(a.handle);
    });

    it("doesn't get anyone out of a ban, a suspension or an open report", async () => {
      const [a, s, mod] = [await ugMember(env), await ugMember(env), await ugMember(env)];
      await makeModerator(env, mod.id);
      const decide = async (targetId: string, body: object) => {
        await req("POST", "/v1/reports", mod.auth, { targetType: "user", targetId, reason: "harassment", community: "ug" });
        const [c] = await env.sql<{ id: string }[]>`SELECT id FROM moderation_cases WHERE target_id = ${targetId} AND status = 'open'`;
        return async () => {
          const auth = tokens(await login(mod.handle));
          await makeModerator(env, mod.id); // confirms the new sign-in
          expect((await req("POST", `/v1/mod/cases/${c!.id}/actions`, auth, body)).statusCode).toBe(201);
        };
      };
      const ban = await decide(a.id, { action: "ban", rule: 1, note: "test" });
      const suspend = await decide(s.id, { action: "suspend", rule: 1, suspensionHours: 168, note: "test" });
      await close(a.auth);
      await close(s.auth);
      later(31 * DAY);
      expect(await erase()).toBe(0); // reports still open
      await ban();
      await suspend();
      expect(await erase()).toBe(2);
      expect(JSON.stringify(await env.sql`SELECT * FROM carried_sanctions`)).not.toContain(a.handle);

      const a2 = await signup(env, `${a.handle}x`);
      expect((await verifyUg(env, a2.auth, `${a.handle}@st.ug.edu.gh`)).status).toBe("banned");
      expect((await req("GET", "/v1/communities/ug/timeline/latest", a2.auth)).statusCode).toBe(403);
      const s2 = await signup(env, `${s.handle}x`);
      expect((await verifyUg(env, s2.auth, `${s.handle}@st.ug.edu.gh`)).status).toBe("active");
      expect((await req("POST", "/v1/communities/ug/posts", s2.auth, { body: "hi" })).json().error.code).toBe("suspended");
    });

    it("can be taken back with a password reset", async () => {
      const a = await ugMember(env);
      await close(a.auth);
      await forgot(`${a.handle}@gmail.com`);
      expect((await reset(`${a.handle}@gmail.com`, codeFromMail(env, `${a.handle}@gmail.com`))).statusCode).toBe(204);
      expect((await login(a.handle, NEW)).json().error.code).toBe("account_deleted");
      expect((await login(a.handle, NEW, { restore: true })).statusCode).toBe(200);
    });
  });
});
