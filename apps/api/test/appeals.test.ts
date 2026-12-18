import { describe, expect, it } from "vitest";
import { setupTestEnv, ugMember } from "./helpers.js";

type Auth = Record<string, string>;

describe("appeals", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "PATCH", url: string, auth: Auth, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const post = async (auth: Auth, body: string) => (await req("POST", "/v1/communities/ug/posts", auth, { body })).json().data;
  async function moderator() {
    const m = await ugMember(env);
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${m.id}`;
    return m;
  }
  const notices = async (auth: Auth) => (await req("GET", "/v1/notifications", auth)).json().data;

  /** Author posts, someone reports, `mod` decides. Returns the author, the voice and the decision's id. */
  async function decided(mod: { auth: Auth }, decision: object) {
    const author = await ugMember(env);
    const reporter = await ugMember(env);
    const p = await post(author.auth, "the hall master is a fraud");
    await req("POST", "/v1/reports", reporter.auth, { targetType: "post", targetId: p.id, reason: "harassment" });
    const [c] = (await req("GET", "/v1/communities/ug/mod/cases", mod.auth)).json().data;
    expect((await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, decision)).statusCode).toBe(201);
    const [n] = await notices(author.auth);
    return { author, post: p, actionId: n.moderation.actionId as string, notice: n };
  }

  it("lets the author appeal once, and a different moderator overturn it", async () => {
    const modA = await moderator();
    const modB = await moderator();
    const { author, post: p, actionId, notice } = await decided(modA, { action: "suspend", rule: 2, suspensionHours: 72, note: "test" });
    expect(notice.moderation).toMatchObject({ canAppeal: true, appeal: null });
    expect((await req("POST", "/v1/communities/ug/posts", author.auth, { body: "hello" })).statusCode).toBe(403);

    expect((await req("POST", "/v1/appeals", author.auth, { actionId, statement: "short" })).statusCode).toBe(422);
    const res = await req("POST", "/v1/appeals", author.auth, { actionId, statement: "I was criticising a public decision, not attacking anyone." });
    expect(res.statusCode).toBe(201);
    expect((await req("POST", "/v1/appeals", author.auth, { actionId, statement: "Please look at this again." })).statusCode).toBe(422);
    const [after] = await notices(author.auth);
    expect(after.moderation).toMatchObject({ canAppeal: false, appeal: { status: "open" } });

    const [ap] = (await req("GET", "/v1/communities/ug/mod/appeals", modA.auth)).json().data;
    expect(ap).toMatchObject({ status: "open", canDecide: false, decision: { action: "suspend", byYou: true, rule: { position: 2 } }, target: { post: { state: "removed" } } });
    // The moderator who decided can't review their own decision.
    expect((await req("POST", `/v1/mod/appeals/${ap.id}/decision`, modA.auth, { decision: "overturned" })).statusCode).toBe(403);

    const ok = await req("POST", `/v1/mod/appeals/${ap.id}/decision`, modB.auth, { decision: "overturned", userMessage: "Fair criticism. Sorry." });
    expect(ok.statusCode).toBe(201);
    expect((await req("POST", `/v1/mod/appeals/${ap.id}/decision`, modB.auth, { decision: "upheld" })).statusCode).toBe(422);

    // The voice is back, the suspension is lifted, and the author is told.
    expect((await req("GET", `/v1/posts/${p.id}`, author.auth)).statusCode).toBe(200);
    expect((await req("POST", "/v1/communities/ug/posts", author.auth, { body: "thank you" })).statusCode).toBe(201);
    const [latest] = await notices(author.auth);
    expect(latest).toMatchObject({ type: "appeal", moderation: { action: "suspend", appeal: { status: "overturned", message: "Fair criticism. Sorry." } } });
    expect((await req("GET", "/v1/communities/ug/mod/appeals?status=decided", modB.auth)).json().data).toHaveLength(1);
    const audit = await env.sql`SELECT action FROM audit_log WHERE action LIKE 'appeal.%' ORDER BY id`;
    expect(audit.map((r) => r.action)).toEqual(["appeal.opened", "appeal.overturned"]);
  });

  it("keeps the decision when upheld, and the strike still counts", async () => {
    const modA = await moderator();
    const modB = await moderator();
    const { author, post: p, actionId } = await decided(modA, { action: "warn", rule: 2 });
    await req("POST", "/v1/appeals", author.auth, { actionId, statement: "I don't think this broke any rule." });
    const [ap] = (await req("GET", "/v1/communities/ug/mod/appeals", modB.auth)).json().data;
    expect((await req("POST", `/v1/mod/appeals/${ap.id}/decision`, modB.auth, { decision: "upheld" })).statusCode).toBe(201);
    expect((await req("GET", `/v1/posts/${p.id}`, author.auth)).statusCode).toBe(404);
    const [n] = await notices(author.auth);
    expect(n).toMatchObject({ type: "appeal", moderation: { appeal: { status: "upheld" } } });
    const [s] = await env.sql`SELECT revoked_at FROM sanctions WHERE action_id = ${actionId}`;
    expect(s!.revoked_at).toBeNull();
  });

  it("restores a banned member when a ban is overturned", async () => {
    const modA = await moderator();
    const modB = await moderator();
    const { author, actionId } = await decided(modA, { action: "ban", rule: 2, note: "test" });
    expect((await req("GET", "/v1/communities/ug/timeline/latest", author.auth)).statusCode).toBe(403);
    // Banned people can still appeal and read their notices.
    expect((await req("POST", "/v1/appeals", author.auth, { actionId, statement: "This account was used by my roommate." })).statusCode).toBe(201);
    const [ap] = (await req("GET", "/v1/communities/ug/mod/appeals", modB.auth)).json().data;
    await req("POST", `/v1/mod/appeals/${ap.id}/decision`, modB.auth, { decision: "overturned" });
    expect((await req("GET", "/v1/communities/ug/timeline/latest", author.auth)).statusCode).toBe(200);
  });

  it("only lets the affected person appeal, within 30 days", async () => {
    const mod = await moderator();
    const other = await ugMember(env);
    const { author, actionId } = await decided(mod, { action: "remove", rule: 2 });
    expect((await req("POST", "/v1/appeals", other.auth, { actionId, statement: "This was unfair to them." })).statusCode).toBe(404);
    expect((await req("GET", "/v1/communities/ug/mod/appeals", other.auth)).statusCode).toBe(403);

    // A moderator never sees their own appeal in the queue.
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${author.id}`;
    await req("POST", "/v1/appeals", author.auth, { actionId, statement: "I think this was a mistake." });
    expect((await req("GET", "/v1/communities/ug/mod/appeals", author.auth)).json().data).toEqual([]);
    expect((await req("GET", "/v1/communities/ug/mod/appeals", mod.auth)).json().data).toHaveLength(1);
    const [own] = await env.sql`SELECT id FROM appeals WHERE user_id = ${author.id}`;
    expect((await req("GET", `/v1/mod/appeals/${own!.id}`, author.auth)).statusCode).toBe(404);
    await env.sql`DELETE FROM appeals`;
    env.clock.now = new Date(env.clock.now.getTime() + 31 * 86_400_000);
    const late = await req("POST", "/v1/appeals", author.auth, { actionId, statement: "I only just saw this notice." });
    expect(late.statusCode).toBe(422);
    const [n] = await notices(author.auth);
    expect(n.moderation.canAppeal).toBe(false);
  });
});

describe("editing your profile", () => {
  const env = setupTestEnv();

  it("updates name, bio and campus details, and clears them with empty values", async () => {
    const me = await ugMember(env, "kojo_p");
    const other = await ugMember(env);
    const patch = (payload: object) => env.app.inject({ method: "PATCH", url: "/v1/me/profile", headers: me.auth, payload });

    const res = await patch({ displayName: "  Kojo Prempeh ", bio: "Level 300 CS. Chess club.", programme: "Computer Science", hall: "Commonwealth", year: 3 });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ handle: "kojo_p", displayName: "Kojo Prempeh", bio: "Level 300 CS. Chess club.", programme: "Computer Science", hall: "Commonwealth", year: 3 });

    const seen = (await env.app.inject({ method: "GET", url: "/v1/users/kojo_p", headers: other.auth })).json().data;
    expect(seen).toMatchObject({ displayName: "Kojo Prempeh", hall: "Commonwealth", year: 3 });
    expect(seen).not.toHaveProperty("email");

    const cleared = (await patch({ hall: "", year: null })).json().data;
    expect(cleared).toMatchObject({ displayName: "Kojo Prempeh", programme: "Computer Science", hall: null, year: null });

    expect((await patch({ displayName: "" })).statusCode).toBe(422);
    expect((await patch({ bio: "x".repeat(161) })).statusCode).toBe(422);
    expect((await patch({ year: 9 })).statusCode).toBe(422);
    expect((await patch({ handle: "someone_else" })).json().data.handle).toBe("kojo_p"); // handle can't change here
  });
});
