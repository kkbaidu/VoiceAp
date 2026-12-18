import { beforeEach, describe, expect, it } from "vitest";
import { memoryPush } from "../src/lib/push.js";
import { sendPushes } from "../src/lib/push-worker.js";
import { setupTestEnv, ugMember } from "./helpers.js";

type User = Awaited<ReturnType<typeof ugMember>>;
const MIN = 60_000;

describe("alerts about urgent cases", () => {
  const env = setupTestEnv();
  let push: ReturnType<typeof memoryPush>;
  beforeEach(() => { push = memoryPush(); env.clock.now = new Date(Math.floor(Date.now() / 600_000) * 600_000); }); // start of a 10-minute slot

  const req = (method: "GET" | "POST", url: string, auth: Record<string, string>, payload?: unknown) =>
    env.app.inject({ method, url: `/v1${url}`, headers: auth, payload: payload as object });
  const voice = async (u: User, body: string) => (await req("POST", "/communities/ug/posts", u.auth, { body })).json().data.id as string;
  const report = async (u: User, targetId: string, reason: string) =>
    expect((await req("POST", "/reports", u.auth, { targetType: "post", targetId, reason })).statusCode).toBe(201);
  const alerts = async (u: User) => (await req("GET", "/notifications", u.auth)).json().data.filter((n: { type: string }) => n.type === "case");
  const unread = async (u: User) => (await req("GET", "/notifications/unread-count", u.auth)).json().data.count;
  const setRole = (u: User, role: string) => env.sql`UPDATE memberships SET role = ${role} WHERE user_id = ${u.id}`;
  const deliver = async () => { const before = push.sent.length; await sendPushes(env.sql, push, env.clock.now); return push.sent.slice(before); };
  const pass = (ms: number) => { env.clock.now = new Date(env.clock.now.getTime() + ms); };
  async function moderator(role = "moderator") {
    const m = await ugMember(env);
    await setRole(m, role);
    await env.sql`UPDATE sessions SET mod_confirmed_at = now() WHERE user_id = ${m.id}`;
    await req("POST", "/me/devices", m.auth, { pushToken: `ExponentPushToken[${m.handle}]`, platform: "ios" });
    return m;
  }
  const CRY = "I don't want to live anymore";

  it("reaches every moderator at once, without saying what it's about on the lock screen", async () => {
    const [a, member, mod, admin] = [await ugMember(env), await ugMember(env), await moderator(), await moderator("admin")];
    await voice(a, CRY);
    for (const m of [mod, admin]) {
      expect(await alerts(m)).toMatchObject([{ actor: null, post: null, read: false, case: { reasons: ["self_harm"] } }]);
      expect(await unread(m)).toBe(1);
    }
    for (const u of [a, member]) expect(await alerts(u)).toEqual([]);
    const sent = await deliver();
    const caseId = (await alerts(mod))[0].case.id;
    expect(sent.map((m) => m.to).sort()).toEqual([mod, admin].map((m) => `ExponentPushToken[${m.handle}]`).sort());
    expect(sent[0]).toMatchObject({ title: "Urgent UG case", body: "Open VoiceAp to review it.", data: { type: "case", caseId }, priority: "high", badge: 1 });
    expect(JSON.stringify(sent)).not.toMatch(new RegExp(`live|harm|${a.handle}`));
    expect(await deliver()).toEqual([]);
  });

  it("alerts once per case, when it becomes urgent, and not for lesser ones", async () => {
    const [a, b, c, mod] = [await ugMember(env), await ugMember(env), await ugMember(env), await moderator()];
    const id = await voice(a, "kys");
    await report(b, id, "harassment");
    expect(await alerts(mod)).toEqual([]);
    await report(c, id, "threat");
    await report(await ugMember(env), id, "threat");
    expect(await alerts(mod)).toHaveLength(1);
    expect((await alerts(mod))[0].case.reasons).toEqual(["harassment", "threat"]);
  });

  it("leaves out the moderator it's about and the one who reported it", async () => {
    const [target, reporter, other] = [await moderator(), await moderator(), await moderator()];
    await report(reporter, await voice(target, "hello"), "threat");
    expect([await alerts(target), await alerts(reporter)]).toEqual([[], []]);
    expect(await alerts(other)).toHaveLength(1);
    expect(await unread(target)).toBe(0);
  });

  it("goes away once the case is decided, or for someone who stops being a moderator", async () => {
    const [a, mod, former] = [await ugMember(env), await moderator(), await moderator()];
    await voice(a, CRY);
    await setRole(former, "member");
    expect(await alerts(former)).toEqual([]);
    expect(await unread(former)).toBe(0);
    expect((await deliver()).map((m) => m.to)).toEqual([`ExponentPushToken[${mod.handle}]`]);
    await req("POST", `/mod/cases/${(await alerts(mod))[0].case.id}/actions`, mod.auth, { action: "no_action" });
    expect(await alerts(mod)).toEqual([]);
    expect(await unread(mod)).toBe(0);
  });

  it("can't be used to flood moderators' phones, or to keep them silent", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    for (let i = 0; i < 4; i++) { await voice(a, `${CRY} ${i}`); pass(MIN); }
    expect(await deliver()).toHaveLength(1);
    expect(await alerts(mod)).toHaveLength(4);
    let buzzes = 0;
    for (let i = 0; i < 4; i++) { pass(5 * MIN); await voice(a, `${CRY}, again ${i}`); buzzes += (await deliver()).length; }
    expect(buzzes).toBe(2); // minutes 9, 14, 19, 24: one in each new 10-minute slot
    await req("POST", "/notifications/read", mod.auth, {});
    await voice(a, `${CRY}, once more`);
    expect(await deliver()).toHaveLength(1); // they've seen the earlier ones
  });
});
