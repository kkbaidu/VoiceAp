import { describe, expect, it } from "vitest";
import { setupTestEnv, signup, ugMember } from "./helpers.js";

type Auth = Record<string, string>;

describe("search", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, auth: Auth, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const post = async (auth: Auth, body: string) => (await req("POST", "/v1/communities/ug/posts", auth, { body })).json().data;
  const raw = (auth: Auth, q: string, type = "posts", extra = "") =>
    req("GET", `/v1/communities/ug/search?q=${encodeURIComponent(q)}&type=${type}${extra}`, auth);
  const search = async (auth: Auth, q: string, type = "posts") => {
    const res = await raw(auth, q, type);
    expect(res.statusCode).toBe(200);
    return res.json().data;
  };
  const bodies = async (auth: Auth, q: string) => (await search(auth, q)).map((p: { body: string }) => p.body);
  const handles = async (auth: Auth, q: string) => (await search(auth, q, "users")).map((p: { handle: string }) => p.handle);

  it("finds voices by word, word start and plural, newest first, a page at a time", async () => {
    const me = await ugMember(env);
    await post(me.auth, "Exam timetable is out");
    await post(me.auth, "Good luck with exams everyone #VoltaHall");
    await post(me.auth, "Water is back in Volta Hall");

    expect(await bodies(me.auth, "exams")).toEqual(["Good luck with exams everyone #VoltaHall", "Exam timetable is out"]);
    expect(await bodies(me.auth, "TIMET")).toEqual(["Exam timetable is out"]);
    expect(await bodies(me.auth, "volta wat")).toEqual(["Water is back in Volta Hall"]); // every word must match
    expect(await bodies(me.auth, "#voltahall")).toEqual(["Good luck with exams everyone #VoltaHall"]);
    expect(await bodies(me.auth, "library")).toEqual([]);

    const first = (await raw(me.auth, "exam", "posts", "&limit=1")).json();
    expect(first.data).toHaveLength(1);
    const second = (await raw(me.auth, "exam", "posts", `&limit=1&cursor=${first.nextCursor}`)).json();
    expect(second.data[0].body).toBe("Exam timetable is out");
    expect(second.nextCursor).toBeNull();
  });

  it("finds words in Ghanaian languages", async () => {
    const me = await ugMember(env);
    await post(me.auth, "Ɛte sɛn, mo ho yɛ?");
    expect(await bodies(me.auth, "sɛn")).toEqual(["Ɛte sɛn, mo ho yɛ?"]);
  });

  it("treats symbols as plain text", async () => {
    const me = await ugMember(env, "ama_k");
    await post(me.auth, "Fees (2026) are up");
    for (const q of ["fees & | ! :*", "'); DROP TABLE posts; --", "((", "%%", "\\\\", "__"]) {
      for (const type of ["posts", "users", "hashtags"]) expect((await raw(me.auth, q, type)).statusCode).toBe(200);
    }
    expect(await bodies(me.auth, "fees (2026)")).toHaveLength(1);
    expect(await handles(me.auth, "%%")).toEqual([]); // not a wildcard
  });

  it("leaves out voices that are deleted, hidden, blocked or muted", async () => {
    const me = await ugMember(env);
    const a = await ugMember(env);
    const b = await ugMember(env);
    const gone = await post(a.auth, "shuttle one");
    const hidden = await post(a.auth, "shuttle two");
    await post(a.auth, "shuttle three");
    await post(b.auth, "shuttle four");
    await req("DELETE", `/v1/posts/${gone.id}`, a.auth);
    await env.sql`UPDATE posts SET moderation_state = 'hidden' WHERE id = ${hidden.id}`;
    expect(await bodies(me.auth, "shuttle")).toEqual(["shuttle four", "shuttle three"]);

    await req("POST", "/v1/me/muted-words", me.auth, { phrase: "three" });
    expect(await bodies(me.auth, "shuttle")).toEqual(["shuttle four"]);
    await req("POST", `/v1/users/${me.id}/block`, b.auth); // they blocked me
    expect(await bodies(me.auth, "shuttle")).toEqual([]);
  });

  it("finds members by handle or name, best match first, forgiving typos", async () => {
    const me = await ugMember(env, "viewer");
    const ama = await ugMember(env, "ama_k");
    const kumi = await ugMember(env, "theama");
    await req("PATCH", "/v1/me/profile", ama.auth, { displayName: "Abena Mensah" });
    await req("PATCH", "/v1/me/profile", kumi.auth, { displayName: "Kwabena Owusu" });
    await signup(env, "ama_outsider"); // never joined UG

    expect(await handles(me.auth, "@ama")).toEqual(["ama_k", "theama"]);
    expect(await handles(me.auth, "mensah")).toEqual(["ama_k"]);
    expect(await handles(me.auth, "Mensa")).toEqual(["ama_k"]);
    expect(await handles(me.auth, "Mensha")).toEqual(["ama_k"]); // typo
    expect(await handles(me.auth, "st.ug.edu.gh")).toEqual([]); // emails aren't searchable
    const [person] = await search(me.auth, "ama_k", "users");
    expect(person).toMatchObject({ id: ama.id, displayName: "Abena Mensah", affiliation: "student" });
    expect(person).not.toHaveProperty("email");

    await req("POST", `/v1/users/${ama.id}/block`, me.auth);
    expect(await handles(me.auth, "ama")).toEqual(["theama"]);
  });

  it("finds hashtags that still have a visible voice", async () => {
    const me = await ugMember(env);
    const other = await ugMember(env);
    await post(me.auth, "a #VoltaHall");
    await post(other.auth, "b #voltahall");
    await post(me.auth, "c #Volta");
    const p = await post(me.auth, "d #VoltaSecret");
    await req("DELETE", `/v1/posts/${p.id}`, me.auth);

    expect(await search(me.auth, "#volta", "hashtags")).toEqual([
      { tag: "volta", display: "Volta", posts: 1, authors: 1 },
      { tag: "voltahall", display: "VoltaHall", posts: 2, authors: 2 },
    ]);
    expect((await search(me.auth, "volta hall", "hashtags")).map((h: { tag: string }) => h.tag)).toEqual(["voltahall"]);
  });

  it("is for members only and needs two characters", async () => {
    const me = await ugMember(env);
    const outsider = await signup(env);
    expect((await raw(outsider.auth, "water")).statusCode).toBe(403);
    expect((await raw(me.auth, "w")).statusCode).toBe(422);
    expect((await raw(me.auth, "x".repeat(81))).statusCode).toBe(422);
  });
});
