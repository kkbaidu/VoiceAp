import { describe, expect, it } from "vitest";
import { departsFromLadder, suggestedStep } from "@voiceap/shared";
import { setupTestEnv, ugMember } from "./helpers.js";

type User = Awaited<ReturnType<typeof ugMember>>;
const DAY = 86_400_000;
const none = { strikes: 0, laterStrikes: 0, helpFirst: false, banned: false };

describe("strike ladder", () => {
  it("goes from a warning through longer suspensions to a ban", () => {
    expect([0, 1, 2, 3, 4, 9].map((strikes) => suggestedStep({ ...none, strikes }, false))).toEqual([
      { action: "warn" }, { action: "suspend", hours: 24 }, { action: "suspend", hours: 72 }, { action: "suspend", hours: 168 }, { action: "ban" }, { action: "ban" },
    ]);
    expect(suggestedStep(none, true)).toEqual({ action: "ban" });
    expect(suggestedStep({ ...none, strikes: 3, helpFirst: true }, true)).toBeNull();
  });

  it("knows when a decision differs", () => {
    const day = suggestedStep({ ...none, strikes: 1 }, false);
    expect(departsFromLadder({ action: "suspend", suspensionHours: 24 }, day)).toBe(false);
    expect(departsFromLadder({ action: "no_action" }, day)).toBe(false);
    for (const d of [{ action: "suspend", suspensionHours: 72 }, { action: "warn" }, { action: "remove" }, { action: "ban" }] as const) expect(departsFromLadder(d, day), d.action).toBe(true);
    expect(departsFromLadder({ action: "remove" }, { action: "warn" })).toBe(false);
    expect(departsFromLadder({ action: "ban" }, null)).toBe(false);
  });

  const env = setupTestEnv();
  const req = (method: "GET" | "POST", url: string, auth: Record<string, string>, payload?: unknown) =>
    env.app.inject({ method, url: `/v1${url}`, headers: auth, payload: payload as object });
  const pass = (ms: number) => { env.clock.now = new Date(env.clock.now.getTime() + ms); };
  async function setup() {
    const [author, reporter, mod] = [await ugMember(env), await ugMember(env), await ugMember(env)];
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${mod.id}`;
    return { author, reporter, mod };
  }
  const voice = async (u: User, body: string) => {
    const r = await req("POST", "/communities/ug/posts", u.auth, { body });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data.id as string;
  };
  const report = async (u: User, targetId: string, reason = "harassment") => {
    await req("POST", "/reports", u.auth, { targetType: "post", targetId, reason });
    const [c] = await env.sql`SELECT id FROM moderation_cases WHERE target_id = ${targetId} AND status = 'open'`;
    return c!.id as string;
  };
  const detail = async (u: User, id: string) => (await req("GET", `/mod/cases/${id}`, u.auth)).json().data;
  const decide = (u: User, id: string, body: object) => req("POST", `/mod/cases/${id}/actions`, u.auth, body);

  it("climbs a step each time, and needs a reason for anything else", async () => {
    const { author, reporter, mod } = await setup();
    let id = await report(reporter, await voice(author, "one"));
    expect((await detail(mod, id)).ladder).toEqual(none);
    const refused = await decide(mod, id, { action: "suspend", rule: 2, suspensionHours: 168 });
    expect(refused.statusCode).toBe(422);
    expect(refused.json().error.details.fields.note).toContain("Say why");
    expect((await decide(mod, id, { action: "warn", rule: 2 })).statusCode).toBe(201);
    pass(DAY);
    id = await report(reporter, await voice(author, "two"));
    expect((await detail(mod, id)).ladder.strikes).toBe(1);
    expect((await decide(mod, id, { action: "warn", rule: 2 })).statusCode).toBe(422);
    expect((await decide(mod, id, { action: "suspend", rule: 2, suspensionHours: 24 })).statusCode).toBe(201);
    pass(2 * DAY);
    id = await report(reporter, await voice(author, "three"));
    expect((await decide(mod, id, { action: "warn", rule: 2, note: "much milder this time" })).statusCode).toBe(201);
    expect((await detail(mod, id)).actions[0]).toMatchObject({ action: "warn", suggested: { action: "suspend", hours: 72 }, note: "much milder this time" });
  });

  it("doesn't count strikes given after the voice was posted", async () => {
    const { author, reporter, mod } = await setup();
    const [a, b] = [await voice(author, "one"), await voice(author, "two")];
    pass(DAY);
    const [first, second] = [await report(reporter, a), await report(reporter, b)];
    await decide(mod, first, { action: "warn", rule: 2 });
    expect((await detail(mod, second)).ladder).toEqual({ strikes: 0, laterStrikes: 1, helpFirst: false, banned: false });
    expect((await decide(mod, second, { action: "warn", rule: 2 })).statusCode).toBe(201);
  });

  it("forgets strikes after six months or a successful appeal", async () => {
    const { author, reporter, mod } = await setup();
    for (const text of ["one", "two"]) { await decide(mod, await report(reporter, await voice(author, text)), { action: "warn", rule: 2, note: "x" }); pass(DAY); }
    await env.sql`UPDATE sanctions SET revoked_at = ${env.clock.now} WHERE id = (SELECT id FROM sanctions ORDER BY starts_at LIMIT 1)`;
    expect((await detail(mod, await report(reporter, await voice(author, "three")))).ladder.strikes).toBe(1);
    pass(181 * DAY);
    expect((await detail(mod, await report(reporter, await voice(author, "four")))).ladder).toEqual(none);
  });

  it("suggests nothing for someone already banned", async () => {
    const { author, reporter, mod } = await setup();
    const [a, b] = [await voice(author, "one"), await voice(author, "two")];
    const [first, second] = [await report(reporter, a), await report(reporter, b)];
    await decide(mod, first, { action: "ban", rule: 2, note: "threats" });
    expect((await detail(mod, second)).ladder.banned).toBe(true);
    expect((await decide(mod, second, { action: "remove", rule: 2 })).statusCode).toBe(201);
  });

  it("suggests a ban at once for the zero-tolerance rule, and nothing when someone may be at risk", async () => {
    const { author, reporter, mod } = await setup();
    const id = await report(reporter, await voice(author, "one"), "child_safety");
    expect((await detail(mod, id)).rules.filter((r: { banAtOnce: boolean }) => r.banAtOnce).map((r: { position: number }) => r.position)).toEqual([5]);
    expect((await decide(mod, id, { action: "remove", rule: 5 })).statusCode).toBe(422);
    expect((await decide(mod, id, { action: "ban", rule: 5 })).statusCode).toBe(201);
    const other = await ugMember(env);
    const risk = await report(reporter, await voice(other, "two"), "self_harm");
    expect((await detail(mod, risk)).ladder.helpFirst).toBe(true);
  });
});
