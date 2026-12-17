import { describe, expect, it } from "vitest";
import { setupTestEnv, signup, ugMember, verifyUg } from "./helpers.js";

describe("voices, likes and feeds", () => {
  const env = setupTestEnv();
  const post = (auth: Record<string, string>, body: string, replyToId?: string) =>
    env.app.inject({ method: "POST", url: "/v1/communities/ug/posts", headers: auth, payload: { body, replyToId } });
  const get = (auth: Record<string, string>, url: string) => env.app.inject({ method: "GET", url, headers: auth });

  it("blocks people who haven't verified a UG email", async () => {
    const outsider = await signup(env);
    expect((await post(outsider.auth, "hello")).json().error.code).toBe("membership_required");
    expect((await get(outsider.auth, "/v1/communities/ug/timeline/latest")).statusCode).toBe(403);
  });

  it("asks verified members to accept the rules before posting", async () => {
    const user = await signup(env);
    await verifyUg(env, user.auth, "new@st.ug.edu.gh", false);
    expect((await post(user.auth, "hello")).json().error.code).toBe("rules_not_accepted");
  });

  it("posts a voice with hashtags and shows it in the community feed", async () => {
    const ama = await ugMember(env, "ama");
    const res = await post(ama.auth, "Water has been off in Volta Hall since 6am. #VoltaHall #voltahall #Water");
    expect(res.statusCode).toBe(201);
    expect(res.json().data).toMatchObject({ kind: "original", communitySlug: "ug", author: { handle: "ama", affiliation: "student" } });
    const tags = await env.sql`SELECT tag FROM hashtags ORDER BY tag`;
    expect(tags.map((t) => t.tag)).toEqual(["voltahall", "water"]);

    const kwame = await ugMember(env, "kwame");
    const feed = await get(kwame.auth, "/v1/communities/ug/timeline/latest");
    expect(feed.json().data.map((p: { body: string }) => p.body)).toEqual([expect.stringContaining("Volta Hall")]);
  });

  it("enforces the 280-character limit", async () => {
    const user = await ugMember(env);
    const res = await post(user.auth, "a".repeat(281));
    expect(res.statusCode).toBe(422);
    expect(res.json().error.details.fields.body).toMatch(/280/);
  });

  it("threads replies and counts them", async () => {
    const ama = await ugMember(env);
    const jcr = await ugMember(env);
    const root = (await post(ama.auth, "Any news on the water?")).json().data;
    const reply = (await post(jcr.auth, "Tankers coming this afternoon.", root.id)).json().data;
    const nested = (await post(ama.auth, "Thanks!", reply.id)).json().data;
    expect(nested.rootId).toBe(root.id);

    const thread = (await get(ama.auth, `/v1/posts/${root.id}/thread`)).json().data;
    expect(thread.post.replyCount).toBe(1);
    expect(thread.replies.data.map((p: { id: string }) => p.id)).toEqual([reply.id]);
    // Replies stay out of the main community feed.
    expect((await get(ama.auth, "/v1/communities/ug/timeline/latest")).json().data).toHaveLength(1);
  });

  it("likes are counted once per person and can be undone", async () => {
    const ama = await ugMember(env);
    const kofi = await ugMember(env);
    const p = (await post(ama.auth, "Like me")).json().data;
    const like = () => env.app.inject({ method: "POST", url: `/v1/posts/${p.id}/like`, headers: kofi.auth });
    await like();
    expect((await like()).json().data.likeCount).toBe(1);
    expect((await get(kofi.auth, `/v1/posts/${p.id}`)).json().data.likedByViewer).toBe(true);
    const unlike = await env.app.inject({ method: "DELETE", url: `/v1/posts/${p.id}/like`, headers: kofi.auth });
    expect(unlike.json().data.likeCount).toBe(0);
  });

  it("hides voices from people outside the community", async () => {
    const ama = await ugMember(env);
    const outsider = await signup(env);
    const p = (await post(ama.auth, "UG only")).json().data;
    expect((await get(outsider.auth, `/v1/posts/${p.id}`)).statusCode).toBe(404);
    expect((await env.app.inject({ method: "POST", url: `/v1/posts/${p.id}/like`, headers: outsider.auth })).statusCode).toBe(404);
  });

  it("builds the Following feed from people you follow", async () => {
    const me = await ugMember(env);
    const friend = await ugMember(env);
    const stranger = await ugMember(env);
    await post(friend.auth, "from a friend");
    await post(stranger.auth, "from a stranger");
    await env.app.inject({ method: "POST", url: `/v1/users/${friend.id}/follow`, headers: me.auth });
    const feed = (await get(me.auth, "/v1/communities/ug/timeline/following")).json().data;
    expect(feed.map((p: { body: string }) => p.body)).toEqual(["from a friend"]);
    const profile = (await get(me.auth, `/v1/users/${friend.handle}`)).json().data;
    expect(profile).toMatchObject({ followerCount: 1, followedByViewer: true, badges: [{ community: "ug", affiliation: "student" }] });
    expect(JSON.stringify(profile)).not.toContain("@st.ug.edu.gh"); // emails are never exposed
  });

  it("pages through the feed with a cursor", async () => {
    const user = await ugMember(env);
    for (let i = 1; i <= 5; i++) await post(user.auth, `voice ${i}`);
    const first = (await get(user.auth, "/v1/communities/ug/timeline/latest?limit=2")).json();
    expect(first.data.map((p: { body: string }) => p.body)).toEqual(["voice 5", "voice 4"]);
    const second = (await get(user.auth, `/v1/communities/ug/timeline/latest?limit=2&cursor=${first.nextCursor}`)).json();
    expect(second.data.map((p: { body: string }) => p.body)).toEqual(["voice 3", "voice 2"]);
  });

  it("lets authors delete their own voices only", async () => {
    const ama = await ugMember(env);
    const kofi = await ugMember(env);
    const p = (await post(ama.auth, "oops")).json().data;
    expect((await env.app.inject({ method: "DELETE", url: `/v1/posts/${p.id}`, headers: kofi.auth })).statusCode).toBe(404);
    expect((await env.app.inject({ method: "DELETE", url: `/v1/posts/${p.id}`, headers: ama.auth })).statusCode).toBe(204);
    expect((await get(ama.auth, "/v1/communities/ug/timeline/latest")).json().data).toHaveLength(0);
  });
});
