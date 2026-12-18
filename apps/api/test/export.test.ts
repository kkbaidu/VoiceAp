import { inflateRawSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { eraseClosedAccounts } from "../src/lib/accounts.js";
import { eraseDeletedVoices } from "../src/lib/erase.js";
import { makeModerator, codeFromMail, config, setupTestEnv, signup, ugMember } from "./helpers.js";

type Auth = Record<string, string>;
const DAY = 86_400_000;
const PASSWORD = "correct horse battery";

/** The files in a zip, read from its index at the end. */
function unzip(zip: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06"));
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const [method, size, name, extra, comment, start] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
    const raw = zip.subarray(from, from + size);
    files.set(zip.subarray(at + 46, at + 46 + name).toString(), method === 8 ? inflateRawSync(raw) : raw);
    at += 46 + name + extra + comment;
  }
  return files;
}

describe("your data", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, auth: Auth = {}, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const ok = async (...a: Parameters<typeof req>) => {
    const r = await req(...a);
    expect(r.statusCode, r.body).toBeLessThan(300);
    return r.body ? r.json().data : undefined;
  };
  const later = (ms: number) => { env.clock.now = new Date(env.clock.now.getTime() + ms); };
  const signIn = async (handle: string, extra = {}) => ({ authorization: `Bearer ${(await ok("POST", "/v1/auth/login", {}, { email: `${handle}@gmail.com`, password: PASSWORD, ...extra })).accessToken}` });
  const post = (auth: Auth, body: string, extra = {}) => ok("POST", "/v1/communities/ug/posts", auth, { body, ...extra });
  const upload = async (auth: Auth, purpose: string) => {
    const photo = await sharp({ create: { width: 300, height: 200, channels: 3, background: "red" } }).jpeg().toBuffer();
    return (await env.app.inject({ method: "POST", url: `/v1/media?purpose=${purpose}`, headers: { ...auth, "content-type": "image/jpeg" }, payload: photo })).json().data.id as string;
  };
  const moderator = async () => {
    const m = await ugMember(env);
    await makeModerator(env, m.id);
    return m;
  };
  const signInModerator = async (m: { id: string; handle: string }) => { const auth = await signIn(m.handle); await makeModerator(env, m.id); return auth; };
  const openCase = async (id: string) => (await env.sql<{ id: string }[]>`SELECT id FROM moderation_cases WHERE target_id = ${id} AND status = 'open'`)[0]!.id;

  describe("erasing deleted voices", () => {
    const erase = () => eraseDeletedVoices(env.sql, env.storage, env.clock.now);
    const left = async () => (await env.sql<{ body: string }[]>`SELECT body FROM posts WHERE kind <> 'revoice' ORDER BY id`).map((p) => p.body);

    it("takes the voice and its photos after 30 days, and leaves everyone else's", async () => {
      const [a, b] = [await ugMember(env), await ugMember(env)];
      const gone = await post(a.auth, "gone #Legon", { media: [{ id: await upload(a.auth, "post") }] });
      await post(a.auth, "stays", { media: [{ id: await upload(a.auth, "post") }] });
      const reply = await post(b.auth, "a reply", { replyToId: gone.id });
      const deeper = await post(a.auth, "a deeper reply", { replyToId: reply.id });
      const quote = await post(b.auth, "a quote", { quoteOfId: gone.id });
      await ok("POST", `/v1/posts/${gone.id}/revoice`, b.auth);
      await ok("POST", `/v1/posts/${gone.id}/like`, b.auth);
      await ok("POST", `/v1/posts/${gone.id}/bookmark`, b.auth);
      await ok("DELETE", `/v1/posts/${gone.id}`, a.auth);
      later(30 * DAY - 60_000);
      expect(await erase()).toBe(0);
      later(60_000);
      expect(await erase()).toBe(1);
      expect(await left()).toEqual(["stays", "a reply", "a deeper reply", "a quote"]);
      expect(env.storage.files.size).toBe(2); // the feed and full size of the photo that stays
      expect(await env.sql`SELECT 1 FROM media`).toHaveLength(1);

      const auth = await signIn(b.handle);
      expect(await ok("GET", `/v1/posts/${quote.id}`, auth)).toMatchObject({ body: "a quote", quoted: null });
      expect((await ok("GET", `/v1/posts/${reply.id}/thread`, auth)).replies.data.map((r: { id: string }) => r.id)).toEqual([deeper.id]);
      // A reply whose original is gone doesn't turn up in the feed as a voice of its own.
      const feed = await ok("GET", "/v1/communities/ug/timeline/latest", auth);
      expect(feed.map((p: { body: string }) => p.body)).toEqual(["a quote", "stays"]);
      await ok("POST", "/v1/communities/ug/posts", auth, { body: "still talking", replyToId: reply.id });
    });

    it("waits for open reports, and until a decision can't be appealed", async () => {
      const [a, b, mod] = [await ugMember(env), await ugMember(env), await moderator()];
      const bad = await post(a.auth, "bad");
      await ok("POST", "/v1/reports", b.auth, { targetType: "post", targetId: bad.id, reason: "spam" });
      await ok("DELETE", `/v1/posts/${bad.id}`, a.auth);
      later(40 * DAY);
      expect(await erase()).toBe(0);
      await ok("POST", `/v1/mod/cases/${await openCase(bad.id)}/actions`, await signInModerator(mod), { action: "warn", rule: 1 });
      later(29 * DAY);
      expect(await erase()).toBe(0);
      const [d] = await env.sql<{ id: string }[]>`SELECT id FROM moderation_actions`;
      await ok("POST", "/v1/appeals", await signIn(a.handle), { actionId: d!.id, statement: "That was a joke." });
      later(5 * DAY);
      expect(await erase()).toBe(0);
      const [ap] = await env.sql<{ id: string }[]>`SELECT id FROM appeals`;
      await env.sql`UPDATE appeals SET status = 'upheld', decided_at = ${env.clock.now} WHERE id = ${ap!.id}`;
      expect(await erase()).toBe(1);
      // The moderators' record survives without the voice.
      const modAuth = await signInModerator(mod);
      const [c] = await env.sql<{ id: string }[]>`SELECT id FROM moderation_cases`;
      expect((await ok("GET", `/v1/mod/cases/${c!.id}`, modAuth)).target.post).toBeNull();
    });

    it("leaves a closed account's voices until the account itself is erased", async () => {
      const a = await ugMember(env);
      const before = await post(a.auth, "deleted before");
      await post(a.auth, "went with the account");
      await ok("DELETE", `/v1/posts/${before.id}`, a.auth);
      later(10 * DAY);
      await ok("POST", "/v1/me/delete", await signIn(a.handle), { password: PASSWORD });
      later(25 * DAY);
      expect(await erase()).toBe(1);
      expect(await left()).toEqual(["went with the account"]);
      later(5 * DAY);
      expect(await erase()).toBe(0);
      expect(await eraseClosedAccounts({ sql: env.sql, storage: env.storage, secret: config.OTP_SECRET }, env.clock.now)).toBe(1);
      expect(await left()).toEqual([]);
    });
  });

  describe("downloading", () => {
    const ask = (auth: Auth, password = PASSWORD) => req("POST", "/v1/me/export", auth, { password });
    const download = async (auth: Auth) => {
      const r = await ask(auth);
      expect(r.statusCode, r.body).toBe(201);
      const file = await req("GET", `/v1/me/export/${r.json().data.id}`, auth);
      expect(file.statusCode).toBe(200);
      expect(file.headers).toMatchObject({ "content-type": "application/zip", "cache-control": "private, no-store" });
      const files = unzip(file.rawPayload);
      return { files, data: JSON.parse(files.get("data.json")!.toString()), page: files.get("Your VoiceAp data.html")!.toString() };
    };

    it("has everything of yours, and nothing private of anyone else's", async () => {
      const [a, b, mod] = [await ugMember(env), await ugMember(env), await moderator()];
      await ok("PATCH", "/v1/me/profile", a.auth, { bio: "<script>alert(1)</script>", avatarMediaId: await upload(a.auth, "avatar") });
      const theirs = await post(b.auth, "words written by b");
      const mine = await post(a.auth, "mine & <b>bold</b>", { media: [{ id: await upload(a.auth, "post"), alt: "a red \"square\"" }] });
      const removed = await post(a.auth, "taken down", { media: [{ id: await upload(a.auth, "post") }] });
      const deleted = await post(a.auth, "deleted by me");
      await post(a.auth, "reply of mine", { replyToId: theirs.id });
      await ok("DELETE", `/v1/posts/${deleted.id}`, a.auth);
      for (const x of ["like", "bookmark", "revoice"]) await ok("POST", `/v1/posts/${theirs.id}/${x}`, a.auth);
      await ok("POST", `/v1/users/${b.id}/follow`, a.auth);
      await ok("POST", "/v1/me/muted-words", a.auth, { phrase: "exams" });
      await ok("POST", "/v1/reports", a.auth, { targetType: "post", targetId: theirs.id, reason: "spam", details: "my report text" });
      await ok("POST", "/v1/reports", b.auth, { targetType: "post", targetId: removed.id, reason: "hate", details: "secret words of the reporter" });
      await ok("POST", `/v1/mod/cases/${await openCase(removed.id)}/actions`, mod.auth, { action: "remove", rule: 1, note: "internal note", userMessage: "Please be kind" });

      const { files, data, page } = await download(a.auth);
      expect(data.account.email).toBe(`${a.handle}@gmail.com`);
      expect(data.emails[0].email).toBe(`${a.handle}@st.ug.edu.gh`);
      expect(data.memberships).toHaveLength(1);
      const by = (body: string) => data.voices.find((v: { body: string }) => v.body === body);
      expect(data.voices).toHaveLength(5);
      expect(by("deleted by me").deletedAt).toBeTruthy();
      expect(by("taken down")).toMatchObject({ state: "removed", photos: [] });
      expect(by("reply of mine").replyTo).toBe(theirs.id);
      expect(data.likes).toMatchObject([{ voiceId: theirs.id, author: b.handle }]);
      expect(data.bookmarks).toHaveLength(1);
      expect(data.following).toMatchObject([{ handle: b.handle }]);
      expect(data.mutedWords[0].phrase).toBe("exams");
      expect(data.reportsSent).toMatchObject([{ reason: "spam", details: "my report text" }]);
      expect(data.moderationDecisions).toMatchObject([{ action: "remove", message: "Please be kind", voiceId: removed.id }]);

      // Both pictures open, and are the ones the page and data point at.
      const photos = [...files.keys()].filter((f) => f.startsWith("photos/")).sort();
      expect(photos).toEqual([data.profile.avatar, by(mine.body).photos[0].file].sort());
      for (const p of photos) expect((await sharp(files.get(p)).metadata()).format).toBe("webp");
      for (const p of photos) expect(page).toContain(`src="${p}"`);
      expect(page).toContain("mine &#38; &#60;b&#62;");
      expect(page).not.toContain("<script>");

      const all = page + JSON.stringify(data);
      for (const secret of ["words written by b", "secret words of the reporter", "internal note", mod.handle, mod.id, `${b.handle}@`, "argon2", a.refreshToken]) expect(all).not.toContain(secret);
    });

    it("works before verifying, and without photos or voices", async () => {
      const { files, data } = await download((await signup(env)).auth);
      expect(data.voices).toEqual([]);
      expect([...files.keys()]).toEqual(["Your VoiceAp data.html", "data.json"]);
    });

    it("needs the password, is only for you, and runs out", async () => {
      const [a, b] = [await signup(env), await signup(env)];
      expect((await ask(a.auth, "wrong")).json().error.details.fields.password).toBeTruthy();
      expect((await ask({})).statusCode).toBe(401);
      const url = `/v1/me/export/${(await ask(a.auth)).json().data.id}`;
      expect(env.mailer.sent.at(-1)).toMatchObject({ to: `${a.handle}@gmail.com`, subject: "Your VoiceAp data was downloaded" });
      expect((await req("GET", url)).statusCode).toBe(401);
      expect((await req("GET", url, b.auth)).statusCode).toBe(404);
      expect((await req("GET", url, a.auth)).statusCode).toBe(200);
      expect((await req("GET", url, a.auth)).statusCode).toBe(200); // a broken download can be tried again
      later(16 * 60_000);
      expect((await req("GET", url, a.auth)).statusCode).toBe(404);
      for (let i = 0; i < 5; i++) expect((await ask(a.auth)).statusCode).toBe(i < 2 ? 201 : 429);
      later(DAY);
      expect((await ask(a.auth)).statusCode).toBe(201);
    });

    it("stops working when the password is reset", async () => {
      const a = await signup(env);
      const email = `${a.handle}@gmail.com`;
      const { id } = (await ask(a.auth)).json().data;
      await ok("POST", "/v1/auth/password/forgot", {}, { email });
      await req("POST", "/v1/auth/password/reset", {}, { email, code: codeFromMail(env, email), password: "a brand new password" });
      const auth = { authorization: `Bearer ${(await ok("POST", "/v1/auth/login", {}, { email, password: "a brand new password" })).accessToken}` };
      expect((await req("GET", `/v1/me/export/${id}`, auth)).statusCode).toBe(404);
    });
  });
});
