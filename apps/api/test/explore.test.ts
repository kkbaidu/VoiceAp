import { describe, expect, it } from "vitest";
import { setupTestEnv, signup, ugMember } from "./helpers.js";

describe("explore: trends, hashtags and profile voices", () => {
  const env = setupTestEnv();
  const post = (auth: Record<string, string>, body: string) =>
    env.app.inject({ method: "POST", url: "/v1/communities/ug/posts", headers: auth, payload: { body } });
  const get = (auth: Record<string, string>, url: string) => env.app.inject({ method: "GET", url, headers: auth });
  const trends = async (auth: Record<string, string>) => (await get(auth, "/v1/communities/ug/trends")).json().data;

  /** Post `body` at a given time by setting the test clock. */
  async function postAt(when: Date, auth: Record<string, string>, body: string) {
    env.clock.now = when;
    const res = await post(auth, body);
    if (res.statusCode !== 201) throw new Error(res.body);
  }

  it("trends a tag when 5+ different people use it in the last hour", async () => {
    const now = new Date();
    const people = [];
    for (let i = 0; i < 6; i++) people.push(await ugMember(env));
    for (const p of people.slice(0, 5)) await postAt(new Date(now.getTime() - 20 * 60_000), p.auth, "No light in Volta again #VoltaHall");
    env.clock.now = now;
    const data = await trends(people[5]!.auth);
    expect(data.trending).toEqual([
      expect.objectContaining({ rank: 1, tag: "voltahall", display: "VoltaHall", authors: 5, posts: 5, context: "Trending in UG" }),
    ]);
  });

  it("counts people, not posts: one person spamming can't make a trend", async () => {
    const spammer = await ugMember(env);
    for (let i = 0; i < 8; i++) await post(spammer.auth, `vote now #Spam${""} ${i}`);
    expect((await trends(spammer.auth)).trending).toEqual([]);
  });

  it("doesn't trend a tag that is always this busy at this hour", async () => {
    const now = new Date();
    const people = [];
    for (let i = 0; i < 6; i++) people.push(await ugMember(env));
    // Same hour on each of the last 7 days, 5 people used #Lecture.
    for (let day = 1; day <= 7; day++) {
      for (const p of people.slice(0, 5)) await postAt(new Date(now.getTime() - day * 86_400_000), p.auth, `#Lecture day ${day}`);
    }
    for (const p of people.slice(0, 5)) await postAt(new Date(now.getTime() - 10 * 60_000), p.auth, "#Lecture today");
    env.clock.now = now;
    const data = await trends(people[5]!.auth);
    // base = 5 authors per day × 7 days / 14 = 2.5 per hour → velocity (5+1)/(2.5+1) ≈ 1.7 < 2
    expect(data.trending).toEqual([]);
    expect(data.popular[0]).toMatchObject({ tag: "lecture", authors: 5 });
  });

  it("shows popular tags this week while nothing is trending", async () => {
    const a = await ugMember(env);
    const b = await ugMember(env);
    await post(a.auth, "Who's going? #SRCDebate");
    await post(b.auth, "Me! #srcdebate");
    await post(a.auth, "only me #Lonely");
    const data = await trends(a.auth);
    expect(data.trending).toEqual([]);
    expect(data.popular).toEqual([expect.objectContaining({ tag: "srcdebate", display: "SRCDebate", authors: 2, posts: 2 })]);
  });

  it("lists voices for a hashtag, case-insensitively", async () => {
    const a = await ugMember(env);
    await post(a.auth, "first #VoltaHall");
    await post(a.auth, "unrelated");
    await post(a.auth, "second #voltahall");
    const res = (await get(a.auth, "/v1/communities/ug/hashtags/VOLTAHALL/posts")).json();
    expect(res.hashtag).toEqual({ tag: "voltahall", display: "VoltaHall" });
    expect(res.data.map((p: { body: string }) => p.body)).toEqual(["second #voltahall", "first #VoltaHall"]);
    expect((await get(a.auth, "/v1/communities/ug/hashtags/nothing/posts")).json().data).toEqual([]);
  });

  it("lists a person's voices on their profile", async () => {
    const ama = await ugMember(env, "ama_p");
    const kofi = await ugMember(env);
    await post(ama.auth, "one");
    await post(ama.auth, "two");
    await post(kofi.auth, "not ama");
    const res = (await get(kofi.auth, "/v1/communities/ug/users/ama_p/posts")).json();
    expect(res.data.map((p: { body: string }) => p.body)).toEqual(["two", "one"]);
  });

  it("keeps trends and hashtags inside the community", async () => {
    const outsider = await signup(env);
    expect((await get(outsider.auth, "/v1/communities/ug/trends")).statusCode).toBe(403);
    expect((await get(outsider.auth, "/v1/communities/ug/hashtags/x/posts")).statusCode).toBe(403);
    expect((await get(outsider.auth, "/v1/communities/ug/users/anyone/posts")).statusCode).toBe(403);
  });
});
