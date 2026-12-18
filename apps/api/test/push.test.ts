import { beforeEach, describe, expect, it } from "vitest";
import { expoPush, memoryPush, type PushMessage } from "../src/lib/push.js";
import { checkPushReceipts, sendPushes } from "../src/lib/push-worker.js";
import { setupTestEnv, ugMember } from "./helpers.js";

type User = Awaited<ReturnType<typeof ugMember>>;
const MIN = 60_000;

describe("push notifications", () => {
  const env = setupTestEnv();
  let push: ReturnType<typeof memoryPush>;
  beforeEach(() => { push = memoryPush(); });

  const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, auth: Record<string, string>, payload?: unknown) =>
    env.app.inject({ method, url: `/v1${url}`, headers: auth, payload: payload as object });
  const phone = (u: User) => `ExponentPushToken[${u.handle}]`;
  const register = async (u: User, pushToken = phone(u)) =>
    expect((await req("POST", "/me/devices", u.auth, { pushToken, platform: "ios" })).statusCode).toBe(204);
  const voice = async (u: User, body: string, extra = {}) => {
    const r = await req("POST", "/communities/ug/posts", u.auth, { body, ...extra });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data.id as string;
  };
  const later = (ms: number) => new Date(env.clock.now.getTime() + ms);
  /** Run the worker and return only what it sent now. */
  const deliver = async (now = env.clock.now) => { const before = push.sent.length; await sendPushes(env.sql, push, now); return push.sent.slice(before); };
  async function pair() {
    const [ama, kofi] = [await ugMember(env), await ugMember(env)];
    await register(ama);
    return { ama, kofi };
  }

  it("pushes a reply once, with the text, where to go and the unread count", async () => {
    const { ama, kofi } = await pair();
    const id = await voice(ama, "Water is back");
    expect(await deliver()).toEqual([]); // nothing about your own voice
    const reply = await voice(kofi, "Finally!", { replyToId: id });
    expect(await deliver()).toEqual([{
      to: phone(ama), title: `${kofi.handle} replied to you`, body: "Finally!", badge: 1,
      data: { type: "reply", postId: reply }, sound: "default", channelId: "default",
    }]);
    expect(await deliver()).toEqual([]);
  });

  it("sends each notification once when two servers run the worker together", async () => {
    const { ama, kofi } = await pair();
    const id = await voice(ama, "hello");
    for (const n of [1, 2, 3]) await voice(kofi, `reply ${n}`, { replyToId: id });
    await Promise.all([sendPushes(env.sql, push, env.clock.now), sendPushes(env.sql, push, env.clock.now)]);
    expect(push.sent.map((m) => m.body).sort()).toEqual(["reply 1", "reply 2", "reply 3"]);
  });

  it("follows the person's choices, and can leave out the voice's text", async () => {
    const { ama, kofi } = await pair();
    expect((await req("GET", "/me/notification-prefs", ama.auth)).json().data).toMatchObject({ likes: true, previews: true });
    const res = await req("PATCH", "/me/notification-prefs", ama.auth, { follows: false, previews: false });
    expect(res.json().data).toMatchObject({ follows: false, previews: false, replies: true });
    await req("PATCH", "/me/notification-prefs", ama.auth, { likes: false });
    expect((await req("GET", "/me/notification-prefs", ama.auth)).json().data).toMatchObject({ likes: false, follows: false });
    expect((await req("PATCH", "/me/notification-prefs", ama.auth, {})).statusCode).toBe(422);

    const id = await voice(ama, "hello");
    await req("POST", `/posts/${id}/like`, kofi.auth);
    await req("POST", `/users/${ama.id}/follow`, kofi.auth);
    await voice(kofi, "private text", { replyToId: id });
    const sent = await deliver();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.data.type).toBe("reply");
    expect(JSON.stringify(sent)).not.toContain("private text");
    // Still in the app's list.
    expect((await req("GET", "/notifications", ama.auth)).json().data).toHaveLength(3);
  });

  it("stays quiet about blocked or muted people, deleted voices, read and old notifications", async () => {
    const { ama, kofi } = await pair();
    const id = await voice(ama, "hello");
    const reply = async () => voice(kofi, "hi", { replyToId: id });

    await reply();
    await req("POST", `/users/${kofi.id}/mute`, ama.auth, {});
    expect(await deliver()).toEqual([]);
    await req("DELETE", `/users/${kofi.id}/mute`, ama.auth);

    const gone = await reply();
    expect((await req("DELETE", `/posts/${gone}`, kofi.auth)).statusCode).toBeLessThan(300);
    expect(await deliver()).toEqual([]);

    await reply();
    await req("POST", "/notifications/read", ama.auth, {});
    expect(await deliver()).toEqual([]);

    await reply();
    expect(await deliver(later(61 * MIN))).toEqual([]);

    await reply();
    await req("POST", `/users/${kofi.id}/block`, ama.auth);
    expect(await deliver()).toEqual([]);
  });

  it("buzzes once an hour for likes on the same voice", async () => {
    const { ama, kofi } = await pair();
    const esi = await ugMember(env);
    const [a, b] = [await voice(ama, "one"), await voice(ama, "two")];
    await req("POST", `/posts/${a}/like`, kofi.auth);
    await req("POST", `/posts/${a}/like`, esi.auth);
    await req("POST", `/posts/${b}/like`, esi.auth);
    expect((await deliver()).map((m) => m.data.postId)).toEqual([a, b]);
  });

  it("doesn't reveal what a moderator notice is about, and can't be switched off", async () => {
    const { ama, kofi } = await pair();
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${kofi.id}`;
    await req("PATCH", "/me/notification-prefs", ama.auth, { replies: false, mentions: false, quotes: false, revoices: false, likes: false, follows: false });
    const id = await voice(ama, "something awful");
    await req("POST", "/reports", kofi.auth, { targetType: "post", targetId: id, reason: "harassment" });
    const [c] = (await req("GET", "/communities/ug/mod/cases", kofi.auth)).json().data;
    expect((await req("POST", `/mod/cases/${c.id}/actions`, kofi.auth, { action: "remove", rule: 2, userMessage: "Be kind" })).statusCode).toBe(201);
    const [m] = await deliver();
    expect(m).toMatchObject({ data: { type: "moderation" }, body: "Open VoiceAp to read it." });
    expect(JSON.stringify(m)).not.toMatch(/awful|kind|harass|removed/);
    expect(m!.title).not.toContain(kofi.handle);
  });

  it("stops when they sign out, survives a token refresh, and follows the phone to its new user", async () => {
    const { ama, kofi } = await pair();
    const id = await voice(ama, "hello");
    const refreshed = await env.app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: ama.refreshToken } });
    expect(Object.keys(refreshed.json().data).sort()).toEqual(["accessToken", "refreshToken"]);
    await voice(kofi, "one", { replyToId: id });
    expect(await deliver()).toHaveLength(1);

    const auth = { authorization: `Bearer ${refreshed.json().data.accessToken}` };
    expect((await req("POST", "/auth/logout", auth)).statusCode).toBe(204);
    await voice(kofi, "two", { replyToId: id });
    expect(await deliver()).toEqual([]);

    const esi = await ugMember(env);
    await register(esi);
    await register(kofi, phone(esi)); // Kofi signs in on Esi's phone
    const e = await voice(esi, "mine");
    await voice(await ugMember(env), "reply", { replyToId: e });
    expect(await deliver()).toEqual([]);
    expect((await req("POST", "/me/devices", kofi.auth, { pushToken: "nonsense", platform: "ios" })).statusCode).toBe(422);
  });

  it("forgets phones that removed the app", async () => {
    const { ama, kofi } = await pair();
    await register(ama, "ExponentPushToken[old]");
    const id = await voice(ama, "hello");
    push.gone.add("ExponentPushToken[old]");
    await voice(kofi, "hi", { replyToId: id });
    expect((await deliver()).map((m) => m.to)).toEqual([phone(ama)]);
    const devices = () => env.sql<{ push_token: string }[]>`SELECT push_token FROM devices`;
    expect(await devices()).toHaveLength(1);

    push.results.set("receipt-1", "gone");
    await checkPushReceipts(env.sql, push, later(5 * MIN)); // too early to ask
    expect(await devices()).toHaveLength(1);
    await checkPushReceipts(env.sql, push, later(16 * MIN));
    expect(await devices()).toHaveLength(0);
    expect(await env.sql`SELECT 1 FROM push_receipts`).toHaveLength(0);
  });
});

describe("Expo push service", () => {
  const msg = (to: string): PushMessage => ({ to, title: "t", data: {}, badge: 1, sound: "default", channelId: "default" });

  it("sends 100 at a time, retries when busy, and reads every kind of answer", async () => {
    const sizes: number[] = [];
    let busy = true;
    const fake = (async (_url: string, init: RequestInit) => {
      if (busy) { busy = false; return new Response("", { status: 429 }); }
      const batch = JSON.parse(init.body as string) as PushMessage[];
      sizes.push(batch.length);
      return Response.json({ data: batch.map((m) => m.to === "gone" ? { status: "error", details: { error: "DeviceNotRegistered" } } : { status: "ok", id: m.to }) });
    }) as typeof fetch;
    const results = await expoPush(undefined, { fetch: fake, retryMs: 1 }).send([...Array.from({ length: 100 }, (_, i) => msg(`t${i}`)), msg("gone")]);
    expect(sizes).toEqual([100, 1]);
    expect(results[0]).toEqual({ status: "ok", receiptId: "t0" });
    expect(results[100]).toEqual({ status: "gone" });
  });

  it("doesn't retry when the push may already have been accepted", async () => {
    let calls = 0;
    const fake = (async () => { calls++; throw new Error("timeout"); }) as unknown as typeof fetch;
    expect(await expoPush(undefined, { fetch: fake }).send([msg("a")])).toEqual([{ status: "error", reason: "timeout" }]);
    expect(calls).toBe(1);
  });
});
