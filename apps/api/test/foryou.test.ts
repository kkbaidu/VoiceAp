import { describe, expect, it } from "vitest";
import { mix, type Ranked } from "../src/lib/ranking.js";
import { setupTestEnv, signup, ugMember } from "./helpers.js";

type User = Awaited<ReturnType<typeof ugMember>>;
const HOUR = 3_600_000;

describe("For You feed", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE", url: string, u: User, payload?: unknown) =>
    env.app.inject({ method, url: `/v1${url}`, headers: u.auth, payload: payload as object });
  /** Post as if `hoursAgo`, leaving the clock where it was. */
  async function voice(u: User, body: string, hoursAgo = 1, extra = {}) {
    const now = env.clock.now;
    env.clock.now = new Date(now.getTime() - hoursAgo * HOUR);
    const r = await req("POST", "/communities/ug/posts", u, { body, ...extra });
    env.clock.now = now;
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data.id as string;
  }
  const page = async (u: User, query = "") => {
    const r = await req("GET", `/communities/ug/timeline/for-you${query}`, u);
    expect(r.statusCode, r.body).toBe(200);
    return r.json() as { data: { id: string; body: string }[]; nextCursor: string | null };
  };
  const bodies = async (u: User) => (await page(u)).data.map((p) => p.body);
  const members = (n: number) => Promise.all(Array.from({ length: n }, () => ugMember(env)));
  const like = (u: User, id: string) => req("POST", `/posts/${id}/like`, u);

  it("puts voices people respond to above newer quiet ones, and lets old ones fade", async () => {
    const [me, a, b, c] = await members(4) as [User, User, User, User];
    const popular = await voice(a, "popular", 3);
    await voice(b, "quiet", 1);
    const faded = await voice(c, "popular yesterday", 40);
    for (const id of [popular, faded]) {
      for (const u of [b, c, a]) await like(u, id);
      await voice(b, "reply", 1, { replyToId: id });
    }
    expect(await bodies(me)).toEqual(["popular", "quiet", "popular yesterday"]);
  });

  it("favours people you follow, and voices they like", async () => {
    const [me, friend, stranger, other] = await members(4) as [User, User, User, User];
    await voice(friend, "friend", 2);
    const liked = await voice(stranger, "liked by friend", 1.5);
    const plain = await voice(other, "stranger", 1.2);
    await like(friend, liked);
    await like(stranger, plain);
    expect((await bodies(me))[0]).toBe("stranger");
    await req("POST", `/users/${friend.id}/follow`, me);
    expect(await bodies(me)).toEqual(["liked by friend", "friend", "stranger"]);
  });

  it("can't be gamed by replying to, liking or quoting yourself", async () => {
    const [me, gamer, honest] = await members(3) as [User, User, User];
    const id = await voice(gamer, "look at me", 2);
    await like(gamer, id);
    await req("POST", `/posts/${id}/revoice`, gamer);
    for (let i = 0; i < 5; i++) await voice(gamer, `bump ${i}`, 1, { replyToId: id });
    await voice(honest, "honest", 1.8);
    expect(await bodies(me)).toEqual(["honest", "look at me"]);
  });

  it("shows your own voice first when it's new, then drops it, and moves on from voices you've liked", async () => {
    const [me, a, b] = await members(3) as [User, User, User];
    const first = await voice(a, "first", 1);
    await voice(b, "second", 1.2);
    await voice(me, "mine", 0);
    expect(await bodies(me)).toEqual(["mine", "first", "second"]);
    await like(me, first);
    env.clock.now = new Date(env.clock.now.getTime() + 11 * 60_000);
    expect(await bodies(me)).toEqual(["second", "first"]);
  });

  it("hides blocked and muted people, muted words, removed voices, replies and other communities' outsiders", async () => {
    const [me, blocked, muted, ok] = await members(4) as [User, User, User, User];
    await voice(blocked, "from blocked");
    await voice(muted, "from muted");
    await voice(ok, "exam leaks here");
    const removed = await voice(ok, "removed");
    const kept = await voice(ok, "kept");
    await voice(ok, "a reply", 1, { replyToId: kept });
    await req("POST", `/users/${blocked.id}/block`, me);
    await req("POST", `/users/${muted.id}/mute`, me, {});
    await req("POST", "/me/muted-words", me, { phrase: "leaks" });
    await env.sql`UPDATE posts SET moderation_state = 'removed' WHERE id = ${removed}`;
    expect(await bodies(me)).toEqual(["kept"]);
    const outsider = await signup(env);
    expect((await req("GET", "/communities/ug/timeline/for-you", outsider)).statusCode).toBe(403);
  });

  it("lowers new members whose reports haven't been cleared", async () => {
    const [me, reported, fine] = await members(3) as [User, User, User];
    await voice(reported, "reported", 1);
    await voice(fine, "fine", 1.5);
    expect((await bodies(me))[0]).toBe("reported");
    await req("POST", "/reports", fine, { community: "ug", targetType: "user", targetId: reported.id, reason: "spam" });
    expect(await bodies(me)).toEqual(["fine", "reported"]);
    await env.sql`UPDATE moderation_cases SET status = 'resolved'`; // cleared
    expect((await bodies(me))[0]).toBe("reported");
  });

  it("keeps its order while you scroll, then continues with older voices", async () => {
    const people = await members(6);
    const me = people[0]!;
    const olds: string[] = [];
    for (let i = 0; i < 4; i++) olds.push(await voice(people[1 + i]!, `old ${i}`, 60));
    const recent: string[] = [];
    for (let i = 0; i < 5; i++) recent.push(await voice(people[1 + i]!, `recent ${i}`, 1 + i));

    const seen: string[] = [];
    let p = await page(me, "?limit=2");
    seen.push(...p.data.map((x) => x.id));
    // Meanwhile the lowest voice takes off and a new one arrives.
    for (const u of people.slice(1)) await like(u, recent[4]!);
    await voice(people[1]!, "breaking", 0);
    while (p.nextCursor) {
      p = await page(me, `?limit=2&cursor=${p.nextCursor}`);
      expect(p.data.length).toBeGreaterThan(0);
      seen.push(...p.data.map((x) => x.id));
    }
    expect(seen).toEqual([...recent, ...olds.reverse()]);
    // A refresh brings both changes in.
    expect((await bodies(me)).slice(0, 2)).toEqual(["recent 4", "breaking"]);
    for (const bad of ["nonsense", `r.${Date.now() + 9e9}.0`]) {
      expect((await req("GET", `/communities/ug/timeline/for-you?cursor=${bad}`, me)).statusCode).toBe(422);
    }
  });
});

describe("mixing the feed", () => {
  const r = (id: string, over: Partial<Ranked> = {}): Ranked => ({ id, authorId: id, tags: [], followed: false, newMember: false, own: false, ...over });
  const many = (n: number, prefix: string, over: Partial<Ranked> = {}) => Array.from({ length: n }, (_, i) => r(`${prefix}${i}`, over));

  it("shows at most 2 voices by one person and 3 on one topic in any 10", () => {
    const out = mix([...many(5, "a", { authorId: "A" }), ...many(5, "t", { tags: ["srcdebate"] }), ...many(40, "x")], 0);
    expect(out).toHaveLength(50);
    for (let i = 0; i + 10 <= out.length; i++) {
      const ten = out.slice(i, i + 10);
      expect(ten.filter((x) => x.startsWith("a")).length).toBeLessThanOrEqual(2);
      expect(ten.filter((x) => x.startsWith("t")).length).toBeLessThanOrEqual(3);
    }
    expect(out[0]).toBe("a0");
  });

  it("never loses a voice, even when one person wrote them all", () => {
    expect(mix(many(12, "a", { authorId: "A" }), 0)).toHaveLength(12);
  });

  it("keeps 3 in 10 for people you follow once you follow 20", () => {
    const items = [...many(20, "x"), ...many(6, "f", { followed: true })];
    expect(mix(items, 5).slice(0, 10).some((x) => x.startsWith("f"))).toBe(false);
    const out = mix(items, 20);
    for (const block of [out.slice(0, 10), out.slice(10, 20)]) expect(block.filter((x) => x.startsWith("f"))).toHaveLength(3);
  });

  it("gives new members a place near the top", () => {
    const out = mix([...many(30, "x"), ...many(3, "n", { newMember: true })], 0);
    expect([out[4], out[14]]).toEqual(["n0", "n1"]);
  });
});
