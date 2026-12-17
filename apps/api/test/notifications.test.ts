import { describe, expect, it } from "vitest";
import { setupTestEnv, signup, ugMember } from "./helpers.js";

describe("notifications", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE", url: string, auth: Record<string, string>, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const list = async (auth: Record<string, string>) => (await req("GET", "/v1/notifications", auth)).json().data;
  const unread = async (auth: Record<string, string>) => (await req("GET", "/v1/notifications/unread-count", auth)).json().data.count;

  it("tells you when someone likes, replies to or follows you", async () => {
    const ama = await ugMember(env, "ama");
    const kofi = await ugMember(env, "kofi");
    const post = (await req("POST", "/v1/communities/ug/posts", ama.auth, { body: "Volta Hall water is off" })).json().data;

    await req("POST", `/v1/posts/${post.id}/like`, kofi.auth);
    await req("POST", "/v1/communities/ug/posts", kofi.auth, { body: "Same in Akuafo", replyToId: post.id });
    await req("POST", `/v1/users/${ama.id}/follow`, kofi.auth);

    const items = await list(ama.auth);
    expect(items.map((n: { type: string }) => n.type)).toEqual(["follow", "reply", "like"]);
    expect(items[0]).toMatchObject({ read: false, actor: { handle: "kofi" }, post: null });
    expect(items[1].post.body).toBe("Same in Akuafo");
    expect(items[2].post).toMatchObject({ id: post.id, body: "Volta Hall water is off" });
    expect(await unread(ama.auth)).toBe(3);
    expect(await list(kofi.auth)).toEqual([]); // nothing for the actor
  });

  it("doesn't notify you about your own actions", async () => {
    const ama = await ugMember(env);
    const post = (await req("POST", "/v1/communities/ug/posts", ama.auth, { body: "talking to myself" })).json().data;
    await req("POST", `/v1/posts/${post.id}/like`, ama.auth);
    await req("POST", "/v1/communities/ug/posts", ama.auth, { body: "still me", replyToId: post.id });
    expect(await unread(ama.auth)).toBe(0);
  });

  it("removes the notification when a like or follow is undone, and never doubles it", async () => {
    const ama = await ugMember(env);
    const kofi = await ugMember(env);
    const post = (await req("POST", "/v1/communities/ug/posts", ama.auth, { body: "hi" })).json().data;
    await req("POST", `/v1/posts/${post.id}/like`, kofi.auth);
    await req("DELETE", `/v1/posts/${post.id}/like`, kofi.auth);
    await req("POST", `/v1/posts/${post.id}/like`, kofi.auth);
    await req("POST", `/v1/users/${ama.id}/follow`, kofi.auth);
    await req("DELETE", `/v1/users/${ama.id}/follow`, kofi.auth);
    expect((await list(ama.auth)).map((n: { type: string }) => n.type)).toEqual(["like"]);
  });

  it("marks notifications as read", async () => {
    const ama = await ugMember(env);
    const kofi = await ugMember(env);
    await req("POST", `/v1/users/${ama.id}/follow`, kofi.auth);
    expect(await unread(ama.auth)).toBe(1);
    expect((await req("POST", "/v1/notifications/read", ama.auth, {})).statusCode).toBe(204);
    expect(await unread(ama.auth)).toBe(0);
    expect((await list(ama.auth))[0].read).toBe(true);
  });

  it("drops notifications about deleted voices", async () => {
    const ama = await ugMember(env);
    const kofi = await ugMember(env);
    const post = (await req("POST", "/v1/communities/ug/posts", ama.auth, { body: "hi" })).json().data;
    const reply = (await req("POST", "/v1/communities/ug/posts", kofi.auth, { body: "hello", replyToId: post.id })).json().data;
    await req("DELETE", `/v1/posts/${reply.id}`, kofi.auth);
    expect(await list(ama.auth)).toEqual([]);
  });

  it("requires sign-in", async () => {
    const outsider = await signup(env);
    expect((await env.app.inject({ method: "GET", url: "/v1/notifications" })).statusCode).toBe(401);
    expect(await list(outsider.auth)).toEqual([]);
  });
});
