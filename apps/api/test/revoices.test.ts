import { describe, expect, it } from "vitest";
import { extractMentions, splitEntities } from "@voiceap/shared";
import { setupTestEnv, signup, ugMember } from "./helpers.js";

type Auth = Record<string, string>;

describe("revoices, quotes, bookmarks and mentions", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE", url: string, auth: Auth, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const post = async (auth: Auth, body: string, extra: object = {}) => (await req("POST", "/v1/communities/ug/posts", auth, { body, ...extra })).json().data;
  const feed = async (auth: Auth, which = "following") => (await req("GET", `/v1/communities/ug/timeline/${which}`, auth)).json().data;
  const notices = async (auth: Auth, filter = "all") => (await req("GET", `/v1/notifications?filter=${filter}`, auth)).json().data;
  const follow = (a: { auth: Auth }, b: { id: string }) => req("POST", `/v1/users/${b.id}/follow`, a.auth);

  it("revoices once, shows the original in followers' feeds, and undoes cleanly", async () => {
    const author = await ugMember(env);
    const fan = await ugMember(env);
    const reader = await ugMember(env);
    await follow(reader, fan);
    const p = await post(author.auth, "Library open till midnight this week");

    const r1 = await req("POST", `/v1/posts/${p.id}/revoice`, fan.auth);
    expect(r1.json().data).toEqual({ revoiced: true, revoiceCount: 1 });
    expect((await req("POST", `/v1/posts/${p.id}/revoice`, fan.auth)).json().data.revoiceCount).toBe(1); // only once

    const [item] = await feed(reader.auth);
    expect(item).toMatchObject({ kind: "revoice", author: { handle: fan.handle }, revoiceOf: { id: p.id, body: p.body, revoiceCount: 1, revoicedByViewer: false } });
    expect((await feed(fan.auth)).find((x: { kind: string }) => x.kind === "revoice").revoiceOf.revoicedByViewer).toBe(true);
    // Latest shows the voice once, not the revoice.
    expect((await feed(reader.auth, "latest")).map((x: { id: string }) => x.id)).toEqual([p.id]);
    // It's on the revoicer's profile, and the author is told.
    const profile = (await req("GET", `/v1/communities/ug/users/${fan.handle}/posts`, reader.auth)).json().data;
    expect(profile[0]).toMatchObject({ kind: "revoice", revoiceOf: { id: p.id } });
    expect((await notices(author.auth))[0]).toMatchObject({ type: "revoice", actor: { handle: fan.handle }, post: { id: p.id } });
    // A revoice row is not a voice of its own.
    expect((await req("GET", `/v1/posts/${item.id}`, reader.auth)).statusCode).toBe(404);

    const undo = await req("DELETE", `/v1/posts/${p.id}/revoice`, fan.auth);
    expect(undo.json().data).toEqual({ revoiced: false, revoiceCount: 0 });
    expect(await feed(reader.auth)).toEqual([]);
    expect(await notices(author.auth)).toEqual([]);
    // And it can be revoiced again.
    expect((await req("POST", `/v1/posts/${p.id}/revoice`, fan.auth)).json().data.revoiceCount).toBe(1);
  });

  it("drops revoices of voices the viewer blocked, muted or deleted", async () => {
    const author = await ugMember(env);
    const fan = await ugMember(env);
    const reader = await ugMember(env);
    await follow(reader, fan);
    const a = await post(author.auth, "First take on the fees");
    const b = await post(author.auth, "Second take on the shuttle");
    await req("POST", `/v1/posts/${a.id}/revoice`, fan.auth);
    await req("POST", `/v1/posts/${b.id}/revoice`, fan.auth);
    expect(await feed(reader.auth)).toHaveLength(2);

    await req("POST", "/v1/me/muted-words", reader.auth, { phrase: "shuttle" });
    expect((await feed(reader.auth)).map((x: { revoiceOf: { id: string } }) => x.revoiceOf.id)).toEqual([a.id]);
    await req("DELETE", `/v1/posts/${a.id}`, author.auth);
    expect(await feed(reader.auth)).toEqual([]);

    const c = await post(author.auth, "Third take");
    await req("POST", `/v1/posts/${c.id}/revoice`, fan.auth);
    await req("POST", `/v1/users/${author.id}/block`, reader.auth);
    expect(await feed(reader.auth)).toEqual([]);
    expect((await req("POST", `/v1/posts/${c.id}/revoice`, reader.auth)).statusCode).toBe(404);
  });

  it("quotes a voice, counts it, tells the author, and lists quotes", async () => {
    const author = await ugMember(env);
    const quoter = await ugMember(env);
    const p = await post(author.auth, "Exams moved to week 14");

    const q = await post(quoter.auth, "This needs to be announced properly", { quoteOfId: p.id });
    expect(q).toMatchObject({ kind: "quote", quoteOfId: p.id, quoted: { id: p.id, body: p.body, author: { handle: author.handle } } });
    expect((await req("GET", `/v1/posts/${p.id}`, author.auth)).json().data.quoteCount).toBe(1);
    expect((await feed(author.auth, "latest")).map((x: { id: string }) => x.id)).toEqual([q.id, p.id]);
    expect((await notices(author.auth))[0]).toMatchObject({ type: "quote", actor: { handle: quoter.handle }, post: { id: q.id } });
    expect((await req("GET", `/v1/posts/${p.id}/quotes`, author.auth)).json().data.map((x: { id: string }) => x.id)).toEqual([q.id]);

    const both = await req("POST", "/v1/communities/ug/posts", quoter.auth, { body: "x", replyToId: p.id, quoteOfId: p.id });
    expect(both.statusCode).toBe(422);

    // If the quoted voice is deleted, the quote stays and says so (quoted: null).
    await req("DELETE", `/v1/posts/${p.id}`, author.auth);
    expect((await req("GET", `/v1/posts/${q.id}`, quoter.auth)).json().data.quoted).toBeNull();

    // Deleting a quote lowers the count.
    const p2 = await post(author.auth, "Another one");
    const q2 = await post(quoter.auth, "Agreed", { quoteOfId: p2.id });
    await req("DELETE", `/v1/posts/${q2.id}`, quoter.auth);
    expect((await req("GET", `/v1/posts/${p2.id}`, author.auth)).json().data.quoteCount).toBe(0);
  });

  it("keeps private bookmarks, newest saved first", async () => {
    const author = await ugMember(env);
    const me = await ugMember(env);
    const a = await post(author.auth, "Bookmark me 1");
    const b = await post(author.auth, "Bookmark me 2");
    await req("POST", `/v1/posts/${b.id}/bookmark`, me.auth);
    env.clock.now = new Date(env.clock.now.getTime() + 1000);
    await req("POST", `/v1/posts/${a.id}/bookmark`, me.auth);
    await req("POST", `/v1/posts/${a.id}/bookmark`, me.auth); // no duplicate

    const list = (await req("GET", "/v1/me/bookmarks?limit=1", me.auth)).json();
    expect(list.data.map((x: { id: string }) => x.id)).toEqual([a.id]);
    expect(list.data[0].bookmarkedByViewer).toBe(true);
    const rest = (await req("GET", `/v1/me/bookmarks?limit=1&cursor=${list.nextCursor}`, me.auth)).json();
    expect(rest.data.map((x: { id: string }) => x.id)).toEqual([b.id]);
    expect(await notices(author.auth)).toEqual([]); // nobody is told

    await req("DELETE", `/v1/posts/${b.id}/bookmark`, me.auth);
    await req("DELETE", `/v1/posts/${a.id}`, author.auth);
    expect((await req("GET", "/v1/me/bookmarks", me.auth)).json().data).toEqual([]);
  });

  it("notifies members who are @mentioned, once, and lists them under Mentions", async () => {
    const author = await ugMember(env, "ama_k");
    const kofi = await ugMember(env, "kofi_m");
    const esi = await ugMember(env, "esi_a");
    await signup(env, "outsider"); // not a UG member: never recorded or told

    const p = await post(author.auth, "Meeting at 4 @Kofi_M @esi_a @outsider @ama_k (email me: ama@st.ug.edu.gh)");
    expect(p.mentions.sort()).toEqual(["esi_a", "kofi_m"]);
    expect((await notices(kofi.auth))[0]).toMatchObject({ type: "mention", actor: { handle: "ama_k" }, post: { id: p.id } });
    expect(await notices(author.auth)).toEqual([]); // mentioning yourself does nothing

    // A reply that also @mentions the parent's author: one notification (the reply), not two.
    await post(kofi.auth, "@ama_k I'll be there", { replyToId: p.id });
    expect((await notices(author.auth)).map((n: { type: string }) => n.type)).toEqual(["reply"]);
    await post(kofi.auth, "Bringing snacks for @esi_a");
    expect((await notices(esi.auth, "mentions")).map((n: { type: string }) => n.type)).toEqual(["mention", "mention"]);
    await req("POST", `/v1/posts/${p.id}/like`, esi.auth);
    expect(await notices(author.auth, "mentions")).toHaveLength(1); // likes aren't mentions
  });

  it("parses mentions and entities like the app shows them", () => {
    expect(extractMentions("hi @Ama_K and @ama_k, mail a@b.com @no @toolonghandle_morethan20")).toEqual(["ama_k"]);
    expect(splitEntities("Hi @ama_k #UG!")).toEqual([
      { text: "Hi " }, { text: "@ama_k", mention: "ama_k" }, { text: " " }, { text: "#UG", tag: "ug" }, { text: "!" },
    ]);
  });
});
