import { describe, expect, it } from "vitest";
import { setupTestEnv, ugMember } from "./helpers.js";

type Auth = Record<string, string>;

describe("reports and moderation", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE", url: string, auth: Auth, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const post = async (auth: Auth, body: string) => (await req("POST", "/v1/communities/ug/posts", auth, { body })).json().data;
  const report = (auth: Auth, targetId: string, reason: string, targetType = "post", details?: string) =>
    req("POST", "/v1/reports", auth, { targetType, targetId, reason, details });
  const queue = async (auth: Auth, status = "open") => (await req("GET", `/v1/communities/ug/mod/cases?status=${status}`, auth)).json().data;
  async function moderator(handle?: string) {
    const m = await ugMember(env, handle);
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${m.id}`;
    return m;
  }

  it("groups reports about one voice into one case, without double counting", async () => {
    const author = await ugMember(env);
    const a = await ugMember(env);
    const b = await ugMember(env);
    const mod = await moderator();
    const p = await post(author.auth, "you are all useless");

    expect((await report(a.auth, p.id, "harassment", "post", "aimed at my hall")).statusCode).toBe(201);
    expect((await report(a.auth, p.id, "spam")).statusCode).toBe(201); // second report by the same person is ignored
    expect((await report(b.auth, p.id, "hate")).statusCode).toBe(201);

    const cases = await queue(mod.auth);
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ severity: 4, reportCount: 2, autoHidden: false, target: { type: "post", post: { id: p.id, state: "visible" } } });
    expect(cases[0].reasons).toEqual([{ reason: "harassment", count: 1 }, { reason: "hate", count: 1 }]);

    const detail = (await req("GET", `/v1/mod/cases/${cases[0].id}`, mod.auth)).json().data;
    expect(detail.reports).toEqual([
      expect.objectContaining({ reason: "harassment", details: "aimed at my hall" }),
      expect.objectContaining({ reason: "hate", details: null }),
    ]);
    expect(detail.reports[0]).not.toHaveProperty("reporter"); // reporters stay anonymous
    expect(detail.rules).toHaveLength(9);
    expect(detail.history).toMatchObject({ voices: 1, activeStrikes: 0, status: "active" });
  });

  it("hides a voice at once when reported for a threat, and restores it if cleared", async () => {
    const author = await ugMember(env);
    const reporter = await ugMember(env);
    const mod = await moderator();
    const p = await post(author.auth, "see you after class");
    await report(reporter.auth, p.id, "threat");

    expect((await req("GET", "/v1/communities/ug/timeline/latest", reporter.auth)).json().data).toEqual([]);
    const [c] = await queue(mod.auth);
    expect(c).toMatchObject({ severity: 5, autoHidden: true, target: { post: { state: "hidden" } } });

    expect((await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, { action: "no_action", note: "a joke between friends" })).statusCode).toBe(201);
    expect((await req("GET", "/v1/communities/ug/timeline/latest", reporter.auth)).json().data).toHaveLength(1);
    expect(await queue(mod.auth)).toEqual([]);
    expect(await queue(mod.auth, "resolved")).toHaveLength(1);
    // No notice for "no action".
    expect((await req("GET", "/v1/notifications", author.auth)).json().data).toEqual([]);
  });

  it("removes a voice and tells the author which rule it broke", async () => {
    const author = await ugMember(env);
    const reporter = await ugMember(env);
    const mod = await moderator();
    const p = await post(author.auth, "Kwame's number is 024 000 0000");
    await report(reporter.auth, p.id, "privacy");
    const [c] = await queue(mod.auth);

    const res = await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, { action: "remove", rule: 3, userMessage: "Please don't share people's numbers." });
    expect(res.statusCode).toBe(201);
    expect((await req("GET", `/v1/posts/${p.id}`, reporter.auth)).statusCode).toBe(404);

    const [notice] = (await req("GET", "/v1/notifications", author.auth)).json().data;
    expect(notice).toMatchObject({
      type: "moderation", actor: null, post: { id: p.id },
      moderation: { action: "remove", message: "Please don't share people's numbers.", rule: { position: 3, title: "Respect privacy" }, endsAt: null },
    });
    const [audit] = await env.sql`SELECT action, actor_id FROM audit_log WHERE entity_id = ${c.id}`;
    expect(audit).toMatchObject({ action: "case.remove", actor_id: mod.id });
  });

  it("suspends: the person can read but not post, reply or like until it ends", async () => {
    const author = await ugMember(env);
    const reporter = await ugMember(env);
    const mod = await moderator();
    const p = await post(author.auth, "spam spam spam");
    const other = await post(reporter.auth, "a normal voice");
    await report(reporter.auth, p.id, "spam");
    const [c] = await queue(mod.auth);
    await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, { action: "suspend", rule: 7, suspensionHours: 24, note: "test" });

    const blocked = await req("POST", "/v1/communities/ug/posts", author.auth, { body: "back again" });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("suspended");
    expect((await req("POST", `/v1/posts/${other.id}/like`, author.auth)).statusCode).toBe(403);
    expect((await req("GET", "/v1/communities/ug/timeline/latest", author.auth)).statusCode).toBe(200);
    const [notice] = (await req("GET", "/v1/notifications", author.auth)).json().data;
    expect(notice.moderation).toMatchObject({ action: "suspend", rule: { position: 7 } });
    expect(notice.moderation.endsAt).toBeTruthy();

    env.clock.now = new Date(env.clock.now.getTime() + 25 * 3_600_000);
    expect((await req("POST", "/v1/communities/ug/posts", author.auth, { body: "lesson learned" })).statusCode).toBe(201);
  });

  it("bans from the community, and a report about a person works the same way", async () => {
    const target = await ugMember(env, "fake_src");
    const reporter = await ugMember(env);
    const mod = await moderator();
    await report(reporter.auth, target.id, "impersonation", "user");
    const [c] = await queue(mod.auth);
    expect(c.target).toMatchObject({ type: "user", user: { handle: "fake_src" }, post: null });

    expect((await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, { action: "remove", rule: 1 })).statusCode).toBe(422);
    expect((await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, { action: "ban" })).statusCode).toBe(422); // needs a rule
    expect((await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, { action: "ban", rule: 1, note: "test" })).statusCode).toBe(201);
    expect((await req("GET", "/v1/communities/ug/timeline/latest", target.auth)).json().error.code).toBe("membership_required");
    // Resolved cases can't be acted on twice.
    expect((await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, { action: "warn", rule: 1 })).statusCode).toBe(422);
  });

  it("counts strikes in the person's history", async () => {
    const author = await ugMember(env);
    const reporter = await ugMember(env);
    const mod = await moderator();
    for (const text of ["first", "second"]) {
      const p = await post(author.auth, text);
      await report(reporter.auth, p.id, "harassment");
      const [c] = await queue(mod.auth);
      if (text === "first") await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, { action: "warn", rule: 2 });
      else {
        const detail = (await req("GET", `/v1/mod/cases/${c.id}`, mod.auth)).json().data;
        expect(detail.history.activeStrikes).toBe(1);
        expect(detail.history.pastDecisions).toEqual([expect.objectContaining({ action: "warn", rule: 2 })]);
      }
    }
  });

  it("keeps the queue to moderators, and moderators off their own cases", async () => {
    const member = await ugMember(env);
    const mod = await moderator();
    const mod2 = await moderator();
    expect((await req("GET", "/v1/communities/ug/mod/cases", member.auth)).statusCode).toBe(403);
    const p = await post(mod.auth, "moderators post too");
    await report(member.auth, p.id, "other");
    const [c] = await queue(mod.auth);
    expect((await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, { action: "no_action" })).statusCode).toBe(403);
    expect((await req("POST", `/v1/mod/cases/${c.id}/actions`, mod2.auth, { action: "no_action" })).statusCode).toBe(201);
    expect((await req("GET", `/v1/mod/cases/${c.id}`, member.auth)).statusCode).toBe(403);
  });

  it("rejects reporting yourself or unknown reasons", async () => {
    const ama = await ugMember(env);
    const p = await post(ama.auth, "mine");
    expect((await report(ama.auth, p.id, "spam")).statusCode).toBe(422);
    expect((await report(ama.auth, ama.id, "spam", "user")).statusCode).toBe(422);
    const other = await ugMember(env);
    expect((await report(other.auth, p.id, "boring")).statusCode).toBe(422);
  });
});
