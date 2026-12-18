import { describe, expect, it } from "vitest";
import { eraseDeletedVoices } from "../src/lib/erase.js";
import { findPhrases } from "../src/lib/phrases.js";
import { setupTestEnv, ugMember } from "./helpers.js";

type Auth = Record<string, string>;
const DAY = 86_400_000;

describe("phrases", () => {
  const reasons = (text: string) => findPhrases(text).map((f) => f.reason);

  it.each([
    ["I will kill you", "threat"], ["I'll KILL you @kofi_m", "threat"], ["i go kill you tonight", "threat"], ["we're going to burn down the SRC office", "threat"],
    ["you will all die on Friday", "threat"], ["I'm going to stab @kofi_m", "threat"], ["There is a bomb in Balme", "threat"],
    ["i will k1ll you", "threat"], ["i will k i l l you", "threat"], ["i will kiiiill you", "threat"], ["I will k\u200bill you", "threat"], ["ｉ ｗｉｌｌ ｋｉｌｌ ｙｏｕ", "threat"],
    ["I want to kill myself", "self_harm"], ["I don't want to live anymore", "self_harm"], ["i wan die", "self_harm"], ["I just want to die", "self_harm"],
    ["Everyone is better off without me", "self_harm"], ["My roommate says she wants to kill herself", "self_harm"],
    ["kill all northerners", "hate"], ["Ewes are animals", "hate"], ["gays should be killed", "hate"],
    ["go and kill yourself", "harassment"], ["KYS", "harassment"], ["Selling her nudes, DM", "sexual"], ["who has child porn", "child_safety"],
    ["Apor for STAT 101, DM me", "academic_fraud"], ["leaked exam questions here", "academic_fraud"], ["I write your assignment for you", "academic_fraud"],
    ["Double your money in 2 days!", "spam"], ["Earn GHS200 daily from home", "spam"], ["Earn 500 cedis per day", "spam"], ["send me your MoMo PIN", "spam"],
  ])("finds: %s", (text, reason) => expect(reasons(text)).toContain(reason));

  it.each([
    "This exam will kill me", "I could kill for some waakye", "I'm dying of laughter", "I want to die laughing", "i wan die for this jollof", "We will kill it at the show tonight",
    "I don't want to live in Pent anymore", "I don't want to live with a roommate", "He committed suicide last year, so sad", "Suicide prevention week starts Monday",
    "Please don't kill yourself over one quiz", "Never send your MoMo PIN to anyone", "I'll shoot you a message later", "We will beat you on Saturday", "Who will attack for Legon Cities?",
    "Police attack campus: what we know", "Northerners are welcome in every hall", "Are Ewes and Fantes related?", "The killer app for students", "Reading about the Rwandan genocide for class",
    "The bomb squad movie is on at Balme", "We are going to the library", "I will kill time at the Night Market", "Cutting myself off sugar this month", "Sussex and Essex are in England",
    "The paper is due on Friday", "Questions have been answered", "I make 3 meals a day", "Check https://example.com/kill/you/kys", "Skyscraper", "Voice up! #HelloLegon",
  ])("leaves alone: %s", (text) => expect(reasons(text)).toEqual([]));

  it("is quick on awkward text", () => {
    const start = performance.now();
    for (const s of ["i ".repeat(140), "we will really ".repeat(20), "a".repeat(280), "leaked sell send ".repeat(16)]) for (let i = 0; i < 50; i++) findPhrases(s);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("screening", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE", url: string, auth: Auth = {}, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const post = async (auth: Auth, body: string, extra = {}) => {
    const r = await req("POST", "/v1/communities/ug/posts", auth, { body, ...extra });
    expect(r.statusCode, r.body).toBe(201);
    return r.json() as { data: { id: string }; support?: boolean };
  };
  const moderator = async () => {
    const m = await ugMember(env);
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${m.id}`;
    return m;
  };
  const queue = async (auth: Auth) => (await req("GET", "/v1/communities/ug/mod/cases", auth)).json().data;
  const bodies = async (url: string, auth: Auth) => (await req("GET", url, auth)).json().data.map((p: { body: string }) => p.body);
  const decide = (auth: Auth, id: string, body: object) => req("POST", `/v1/mod/cases/${id}/actions`, auth, body);
  const FOR_YOU = "/v1/communities/ug/timeline/for-you";
  const LATEST = "/v1/communities/ug/timeline/latest";

  it("tells moderators, and only moderators, without hiding the voice", async () => {
    const [a, b, mod] = [await ugMember(env), await ugMember(env), await moderator()];
    const r = await post(a.auth, "I will kill you @nobody");
    expect(r.support).toBeUndefined();
    await post(a.auth, "Lovely evening");
    const [c, ...more] = await queue(mod.auth);
    expect(more).toEqual([]);
    expect(c).toMatchObject({ severity: 4, reportCount: 0, autoHidden: false, reasons: null, flags: [{ reason: "threat", matched: "i will kill you" }], target: { post: { id: r.data.id, state: "visible" } } });
    expect(await bodies(LATEST, b.auth)).toEqual(["Lovely evening", "I will kill you @nobody"]);
    expect((await req("GET", "/v1/notifications", a.auth)).json().data).toEqual([]);
    expect(JSON.stringify((await req("GET", `/v1/posts/${r.data.id}`, a.auth)).json())).not.toContain("flag");
    expect(await env.sql`SELECT 1 FROM sanctions`).toHaveLength(0);
  });

  it("isn't promoted until a moderator clears it", async () => {
    const [a, b, mod] = [await ugMember(env), await ugMember(env), await moderator()];
    await post(a.auth, "This guy! I will kill you, haha #Banter");
    await post(b.auth, "Same #Banter");
    const popular = async () => (await req("GET", "/v1/communities/ug/trends", b.auth)).json().data;
    expect(await bodies(FOR_YOU, mod.auth)).toEqual(["Same #Banter"]);
    expect(await bodies(FOR_YOU, a.auth)).toContain("This guy! I will kill you, haha #Banter");
    expect(JSON.stringify(await popular())).not.toContain("Banter");
    expect((await decide(mod.auth, (await queue(mod.auth))[0].id, { action: "no_action" })).statusCode).toBe(201);
    expect(await bodies(FOR_YOU, mod.auth)).toHaveLength(2);
    expect(JSON.stringify(await popular())).toContain("Banter");
  });

  it("offers support to someone who may be at risk, and puts it first", async () => {
    const [a, b, mod] = [await ugMember(env), await ugMember(env), await moderator()];
    await post(b.auth, "gays should be killed");
    expect((await post(a.auth, "I don't want to live anymore")).support).toBe(true);
    const [first] = await queue(mod.auth);
    expect(first).toMatchObject({ severity: 5, autoHidden: false, flags: [{ reason: "self_harm" }], target: { post: { state: "visible" } } });
  });

  it("joins reports in one case, and a severe report still hides", async () => {
    const [a, b, mod] = [await ugMember(env), await ugMember(env), await moderator()];
    const { data } = await post(a.auth, "kys");
    expect((await req("POST", "/v1/reports", b.auth, { targetType: "post", targetId: data.id, reason: "threat" })).statusCode).toBe(201);
    const cases = await queue(mod.auth);
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ severity: 5, reportCount: 1, autoHidden: true, reasons: [{ reason: "threat", count: 1 }], flags: [{ reason: "harassment" }] });
    expect((await decide(mod.auth, cases[0].id, { action: "warn", rule: 2 })).statusCode).toBe(201);
    expect((await req("GET", `/v1/mod/cases/${cases[0].id}`, mod.auth)).json().data.flags).toHaveLength(1);
  });

  it("watches the community's own words, in any spelling, kept by moderators only", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    const url = "/v1/communities/ug/mod/terms";
    for (const r of [await req("GET", url, a.auth), await req("POST", url, a.auth, { phrase: "kɔtɔ", reason: "hate" })]) expect(r.statusCode).toBe(403);
    expect((await req("POST", url, mod.auth, { phrase: "a!", reason: "hate" })).json().error.details.fields.phrase).toBeTruthy();
    expect((await req("POST", url, mod.auth, { phrase: "!!!", reason: "hate" })).statusCode).toBe(422);
    const added = await req("POST", url, mod.auth, { phrase: "Kɔtɔ test", reason: "hate" });
    expect(added.statusCode).toBe(201);
    // The same word again only changes its reason.
    expect((await req("POST", url, mod.auth, { phrase: "koto TEST", reason: "harassment" })).json().data.id).toBe(added.json().data.id);
    expect((await req("GET", url, mod.auth)).json().data).toMatchObject([{ phrase: "Kɔtɔ test", reason: "harassment" }]);

    await post(a.auth, "just a kotos testing");
    expect(await queue(mod.auth)).toEqual([]);
    await post(a.auth, "you KOTO, test!");
    expect(await queue(mod.auth)).toMatchObject([{ severity: 3, flags: [{ reason: "harassment", matched: "koto test" }] }]);
    expect((await req("DELETE", `${url}/${added.json().data.id}`, mod.auth)).statusCode).toBe(204);
    expect((await req("DELETE", `${url}/${added.json().data.id}`, mod.auth)).statusCode).toBe(404);
    await post(a.auth, "koto test again");
    expect(await queue(mod.auth)).toHaveLength(1);
    expect((await env.sql`SELECT action FROM audit_log WHERE entity_type = 'screening_term' ORDER BY id`).map((r) => r.action))
      .toEqual(["screening_term.added", "screening_term.added", "screening_term.removed"]);
  });

  it("notices the same text posted again and again", async () => {
    const [a, b, mod] = [await ugMember(env), await ugMember(env), await moderator()];
    const ad = "Cheap laptops at the Night Market, call me today!";
    for (const u of [a, b, a]) await post(u.auth, ad);
    for (let i = 0; i < 5; i++) await post(b.auth, "Good morning");
    expect(await queue(mod.auth)).toEqual([]);
    await post(b.auth, ad);
    expect(await queue(mod.auth)).toMatchObject([{ severity: 1, flags: [{ reason: "spam", matched: "The same text 4 times in a day" }] }]);
  });

  it("forgets the words when the voice is erased, but keeps the moderators' record", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    const { data } = await post(a.auth, "kys");
    await decide(mod.auth, (await queue(mod.auth))[0].id, { action: "no_action" });
    await req("DELETE", `/v1/posts/${data.id}`, a.auth);
    env.clock.now = new Date(env.clock.now.getTime() + 31 * DAY);
    expect(await eraseDeletedVoices(env.sql, env.storage, env.clock.now)).toBe(1);
    expect(await env.sql`SELECT reason, matched FROM screening_flags`).toEqual([{ reason: "harassment", matched: null }]);
  });
});
