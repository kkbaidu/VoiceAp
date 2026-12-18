import { beforeEach, describe, expect, it } from "vitest";
import { remindOverdueCases } from "../src/lib/cases.js";
import { memoryPush } from "../src/lib/push.js";
import { sendPushes } from "../src/lib/push-worker.js";
import { setupTestEnv, ugMember } from "./helpers.js";

type User = Awaited<ReturnType<typeof ugMember>>;
const MIN = 60_000;
const HOUR = 60 * MIN;

describe("reminders about undecided urgent cases", () => {
  const env = setupTestEnv();
  let push: ReturnType<typeof memoryPush>;
  beforeEach(() => { push = memoryPush(); });

  const req = (method: "GET" | "POST", url: string, auth: Record<string, string>, payload?: unknown) =>
    env.app.inject({ method, url: `/v1${url}`, headers: auth, payload: payload as object });
  const voice = async (u: User, body = "I don't want to live anymore") => (await req("POST", "/communities/ug/posts", u.auth, { body })).json().data.id as string;
  const report = (u: User, targetId: string, reason: string) => req("POST", "/reports", u.auth, { targetType: "post", targetId, reason });
  const queue = async (u: User) => (await req("GET", "/communities/ug/mod/cases", u.auth)).json().data;
  const open = async (u: User, id: string) => (await req("GET", `/mod/cases/${id}`, u.auth)).json().data;
  const alerts = async (u: User) => (await req("GET", "/notifications", u.auth)).json().data.filter((n: { type: string }) => n.type === "case");
  const remind = () => remindOverdueCases(env.sql, env.clock.now);
  const deliver = async () => { const before = push.sent.length; await sendPushes(env.sql, push, env.clock.now); return push.sent.slice(before); };
  const pass = (ms: number) => { env.clock.now = new Date(env.clock.now.getTime() + ms); };
  async function moderator() {
    const m = await ugMember(env);
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${m.id}`;
    await req("POST", "/me/devices", m.auth, { pushToken: `ExponentPushToken[${m.handle}]`, platform: "ios" });
    return m;
  }

  it("reminds moderators after an hour, then every three, five times at most", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    await voice(a);
    await deliver();
    await req("POST", "/notifications/read", mod.auth, {});
    pass(59 * MIN);
    expect(await remind()).toBe(0);
    expect((await queue(mod))[0].overdue).toBe(false);
    pass(MIN);
    expect((await Promise.all([remind(), remind()])).sort()).toEqual([0, 1]); // two servers at once
    expect((await queue(mod))[0].overdue).toBe(true);
    expect(await alerts(mod)).toMatchObject([{ read: false, case: { overdue: true, reasons: ["self_harm"] } }]);
    expect(await deliver()).toMatchObject([{ title: "Overdue UG case", priority: "high", badge: 1 }]);
    pass(2 * HOUR);
    expect(await remind()).toBe(0);
    let more = 0;
    for (let i = 0; i < 24; i++) { pass(HOUR); more += await remind(); }
    expect(more).toBe(4);
    expect(await alerts(mod)).toHaveLength(1);
  });

  it("counts the hour from when the case became urgent, and leaves lesser cases alone", async () => {
    const [a, b, mod] = [await ugMember(env), await ugMember(env), await moderator()];
    const id = await voice(a, "kys");
    pass(5 * HOUR);
    expect(await remind()).toBe(0);
    await report(b, id, "threat");
    pass(30 * MIN);
    expect(await remind()).toBe(0);
    expect((await queue(mod))[0].overdue).toBe(false);
    pass(30 * MIN);
    expect(await remind()).toBe(1);
  });

  it("includes the moderator who reported it, never the one it's about, and stops once decided", async () => {
    const [target, reporter] = [await moderator(), await moderator()];
    await report(reporter, await voice(target, "hello"), "threat");
    expect(await alerts(reporter)).toEqual([]);
    pass(HOUR);
    await remind();
    expect(await alerts(reporter)).toHaveLength(1);
    expect(await alerts(target)).toEqual([]);
    const id = (await queue(reporter))[0].id;
    expect((await req("POST", `/mod/cases/${id}/actions`, reporter.auth, { action: "no_action" })).statusCode).toBe(201);
    pass(4 * HOUR);
    expect(await remind()).toBe(0);
    expect((await open(reporter, id)).overdue).toBe(false);
    expect(await env.sql`SELECT 1 FROM case_viewers`).toHaveLength(0);
  });

  it("shows who else is looking, and waits while they are", async () => {
    const [target, kofi, esi] = [await moderator(), await moderator(), await moderator()];
    await report(await ugMember(env), await voice(target, "hello"), "threat");
    const id = (await queue(kofi))[0].id;
    pass(HOUR);
    expect((await open(kofi, id)).looking).toEqual([]); // not yourself
    expect((await queue(esi))[0].looking).toMatchObject([{ handle: kofi.handle }]);
    // The person it's about isn't told who is looking, and doesn't count as looking.
    expect((await open(target, id)).looking).toEqual([]);
    expect((await queue(target))[0].looking).toEqual([]);
    expect((await open(esi, id)).looking.map((l: { handle: string }) => l.handle)).toEqual([kofi.handle]);
    expect(await remind()).toBe(0);
    pass(3 * MIN);
    expect((await queue(esi))[0].looking).toEqual([]);
    expect(await remind()).toBe(1);
  });
});
