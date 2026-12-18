import { describe, expect, it } from "vitest";
import { setupTestEnv, ugMember } from "./helpers.js";

type Auth = Record<string, string>;

describe("block, mute and muted words", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE", url: string, auth: Auth, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const post = async (auth: Auth, body: string, replyToId?: string) =>
    (await req("POST", "/v1/communities/ug/posts", auth, { body, replyToId })).json().data;
  const latest = async (auth: Auth) =>
    (await req("GET", "/v1/communities/ug/timeline/latest", auth)).json().data.map((p: { body: string }) => p.body);

  it("blocking hides both people from each other and stops interaction", async () => {
    const ama = await ugMember(env, "ama");
    const kofi = await ugMember(env, "kofi");
    const amaPost = await post(ama.auth, "from ama");
    await post(kofi.auth, "from kofi");
    await req("POST", `/v1/users/${kofi.id}/follow`, ama.auth);

    expect((await req("POST", `/v1/users/${kofi.id}/block`, ama.auth)).statusCode).toBe(200);

    expect(await latest(ama.auth)).toEqual(["from ama"]);
    expect(await latest(kofi.auth)).toEqual(["from kofi"]); // works both ways
    expect((await req("GET", `/v1/posts/${amaPost.id}`, kofi.auth)).statusCode).toBe(404);
    expect((await req("POST", `/v1/posts/${amaPost.id}/like`, kofi.auth)).statusCode).toBe(404);
    expect((await req("POST", "/v1/communities/ug/posts", kofi.auth, { body: "hey", replyToId: amaPost.id })).statusCode).toBe(404);
    const follow = await req("POST", `/v1/users/${ama.id}/follow`, kofi.auth);
    expect(follow.statusCode).toBe(403);
    expect(follow.json().error.code).toBe("blocked");

    // The follow was removed, and the profile says who blocked whom.
    const profile = (await req("GET", "/v1/users/kofi", ama.auth)).json().data;
    expect(profile).toMatchObject({ followedByViewer: false, blockedByViewer: true, blocksViewer: false, followerCount: 0 });
    expect((await req("GET", "/v1/users/ama", kofi.auth)).json().data.blocksViewer).toBe(true);
    expect((await req("GET", "/v1/communities/ug/users/ama/posts", kofi.auth)).json().data).toEqual([]);

    expect((await req("GET", "/v1/me/blocks", ama.auth)).json().data.map((b: { user: { handle: string } }) => b.user.handle)).toEqual(["kofi"]);
    await req("DELETE", `/v1/users/${kofi.id}/block`, ama.auth);
    expect(await latest(ama.auth)).toEqual(["from kofi", "from ama"]);
  });

  it("blocking hides replies in threads and stops notifications", async () => {
    const ama = await ugMember(env);
    const kofi = await ugMember(env);
    const esi = await ugMember(env);
    const p = await post(ama.auth, "thread");
    await post(kofi.auth, "kofi reply", p.id);
    await post(esi.auth, "esi reply", p.id);
    await req("POST", `/v1/users/${kofi.id}/block`, ama.auth);

    const thread = (await req("GET", `/v1/posts/${p.id}/thread`, ama.auth)).json().data;
    expect(thread.replies.data.map((r: { body: string }) => r.body)).toEqual(["esi reply"]);
    const notes = (await req("GET", "/v1/notifications", ama.auth)).json().data;
    expect(notes.map((n: { actor: { id: string } }) => n.actor.id)).toEqual([esi.id]); // kofi's reply notice was removed
  });

  it("muting quiets feeds and notifications but not profiles", async () => {
    const ama = await ugMember(env);
    const kofi = await ugMember(env, "kofi_mute");
    await post(kofi.auth, "loud voice");
    const mine = await post(ama.auth, "mine");
    await req("POST", `/v1/users/${kofi.id}/mute`, ama.auth, {});
    await req("POST", `/v1/posts/${mine.id}/like`, kofi.auth);

    expect(await latest(ama.auth)).toEqual(["mine"]);
    expect((await req("GET", "/v1/notifications/unread-count", ama.auth)).json().data.count).toBe(0);
    expect((await req("GET", "/v1/communities/ug/users/kofi_mute/posts", ama.auth)).json().data).toHaveLength(1);
    expect((await req("GET", "/v1/users/kofi_mute", ama.auth)).json().data.mutedByViewer).toBe(true);

    await req("DELETE", `/v1/users/${kofi.id}/mute`, ama.auth);
    expect(await latest(ama.auth)).toHaveLength(2);
    expect((await req("GET", "/v1/notifications/unread-count", ama.auth)).json().data.count).toBe(1); // it comes back
  });

  it("a mute for 1 day ends by itself", async () => {
    const ama = await ugMember(env);
    const kofi = await ugMember(env);
    await post(kofi.auth, "hello");
    const res = (await req("POST", `/v1/users/${kofi.id}/mute`, ama.auth, { days: 1 })).json().data;
    expect(res.expiresAt).toBeTruthy();
    expect(await latest(ama.auth)).toEqual([]);
    env.clock.now = new Date(env.clock.now.getTime() + 25 * 3_600_000);
    expect(await latest(ama.auth)).toEqual(["hello"]);
  });

  it("muted words hide whole-word matches, any case, including hashtags", async () => {
    const ama = await ugMember(env);
    const kofi = await ugMember(env);
    for (const body of ["Water is back", "waterproof shoes", "No light again #VoltaHall", "price is $5 (cheap)", "all fine"]) {
      await post(kofi.auth, body);
    }
    for (const phrase of ["water", "#voltahall", "$5 (cheap"]) {
      expect((await req("POST", "/v1/me/muted-words", ama.auth, { phrase })).statusCode).toBe(201);
    }
    expect(await latest(ama.auth)).toEqual(["all fine", "waterproof shoes"]);
    const words = (await req("GET", "/v1/me/muted-words", ama.auth)).json().data;
    expect(words.map((w: { phrase: string }) => w.phrase).sort()).toEqual(["#voltahall", "$5 (cheap", "water"]);
    await req("DELETE", `/v1/me/muted-words/${words.find((w: { phrase: string }) => w.phrase === "water").id}`, ama.auth);
    expect(await latest(ama.auth)).toContain("Water is back");
    // Muted words don't apply to other people.
    expect(await latest(kofi.auth)).toHaveLength(5);
  });

  it("rejects bad input", async () => {
    const ama = await ugMember(env);
    expect((await req("POST", `/v1/users/${ama.id}/block`, ama.auth)).statusCode).toBe(422);
    expect((await req("POST", "/v1/me/muted-words", ama.auth, { phrase: "  " })).statusCode).toBe(422);
    expect((await req("POST", `/v1/users/${ama.id}/mute`, ama.auth, { days: 3 })).statusCode).toBe(422);
  });
});

describe("rate limits", () => {
  const env = setupTestEnv();

  it("new members can post 20 voices a day in their first week", async () => {
    const ama = await ugMember(env);
    for (let i = 0; i < 20; i++) {
      const res = await env.app.inject({ method: "POST", url: "/v1/communities/ug/posts", headers: ama.auth, payload: { body: `voice ${i}` } });
      expect(res.statusCode).toBe(201);
    }
    const blocked = await env.app.inject({ method: "POST", url: "/v1/communities/ug/posts", headers: ama.auth, payload: { body: "one more" } });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.message).toMatch(/first week/);
    env.clock.now = new Date(env.clock.now.getTime() + 25 * 3_600_000);
    expect((await env.app.inject({ method: "POST", url: "/v1/communities/ug/posts", headers: ama.auth, payload: { body: "next day" } })).statusCode).toBe(201);
  });

  it("allows 50 follows an hour", async () => {
    const ama = await ugMember(env);
    const others = [];
    for (let i = 0; i < 51; i++) others.push(await ugMember(env));
    for (const o of others.slice(0, 50)) {
      expect((await env.app.inject({ method: "POST", url: `/v1/users/${o.id}/follow`, headers: ama.auth })).statusCode).toBe(200);
    }
    expect((await env.app.inject({ method: "POST", url: `/v1/users/${others[50]!.id}/follow`, headers: ama.auth })).statusCode).toBe(429);
  });
});
