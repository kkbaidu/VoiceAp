import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { sweepRemovedPhotos } from "../src/lib/media.js";
import { setupTestEnv, signup, ugMember } from "./helpers.js";

type Auth = Record<string, string>;
const DAY = 86_400_000;

describe("removing profile photos", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "PATCH", url: string, auth: Auth = {}, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const moderator = async () => {
    const m = await ugMember(env);
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${m.id}`;
    return m;
  };
  async function setPhoto(auth: Auth, purpose: "avatar" | "banner") {
    const data = await sharp({ create: { width: 50, height: 50, channels: 3, background: "blue" } }).jpeg().toBuffer();
    const up = await env.app.inject({ method: "POST", url: `/v1/media?purpose=${purpose}`, headers: { ...auth, "content-type": "image/jpeg" }, payload: data });
    const res = await req("PATCH", "/v1/me/profile", auth, { [`${purpose}MediaId`]: up.json().data.id });
    return res.json().data[`${purpose}Url`] as string;
  }
  const status = async (url: string) => (await env.app.inject({ url })).statusCode;
  const me = async (auth: Auth) => (await req("GET", "/v1/me", auth)).json().data;
  const notices = async (auth: Auth) => (await req("GET", "/v1/notifications", auth)).json().data;

  /** A member with both photos, reported; returns the case as `mod` sees it. */
  async function reported(mod: { auth: Auth }) {
    const person = await ugMember(env);
    const avatar = await setPhoto(person.auth, "avatar");
    const banner = await setPhoto(person.auth, "banner");
    const reporter = await ugMember(env);
    await req("POST", "/v1/reports", reporter.auth, { community: "ug", targetType: "user", targetId: person.id, reason: "sexual" });
    const [c] = (await req("GET", "/v1/communities/ug/mod/cases", mod.auth)).json().data;
    const id = (purpose: string) => c.target.photos.find((p: { purpose: string }) => p.purpose === purpose).id as string;
    const decide = (body: object) => req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, body);
    return { person, reporter, avatar, banner, case: c, id, decide };
  }

  it("takes down only the chosen photo, tells the person, and restores it if an appeal succeeds", async () => {
    const [modA, modB] = [await moderator(), await moderator()];
    const r = await reported(modA);
    expect(r.case.target.photos.map((p: { purpose: string }) => p.purpose)).toEqual(["avatar", "banner"]);
    expect((await r.decide({ action: "remove", rule: 1 })).statusCode).toBe(422); // which photo?
    const res = await r.decide({ action: "remove", rule: 1, removePhotos: [r.id("avatar")], userMessage: "Please choose another." });
    expect(res.statusCode, res.body).toBe(201);

    expect(await me(r.person.auth)).toMatchObject({ avatarUrl: null, bannerUrl: r.banner });
    expect(await status(r.avatar)).toBe(404);
    expect(await status(r.banner)).toBe(200);
    const [n] = await notices(r.person.auth);
    expect(n).toMatchObject({ type: "moderation", moderation: { action: "remove", about: "user", removedPhotos: ["avatar"], canAppeal: true } });
    const [strikes] = await env.sql`SELECT count(*)::int AS n FROM sanctions`;
    expect(strikes!.n).toBe(0);

    // Moderators can still see what was removed.
    const detail = (await req("GET", `/v1/mod/cases/${r.case.id}`, modA.auth)).json().data;
    expect(detail.actions[0].removedPhotos).toEqual(["avatar"]);
    expect(await status(detail.actions[0].removedMedia[0].url)).toBe(200);

    await req("POST", "/v1/appeals", r.person.auth, { actionId: n.moderation.actionId, statement: "It's a photo of my sister's wedding." });
    const [ap] = (await req("GET", "/v1/communities/ug/mod/appeals", modB.auth)).json().data;
    expect(await status(ap.decision.removedMedia[0].url)).toBe(200);
    expect((await req("POST", `/v1/mod/appeals/${ap.id}/decision`, modB.auth, { decision: "overturned" })).statusCode).toBe(201);
    expect((await me(r.person.auth)).avatarUrl).toBe(r.avatar);
    expect(await status(r.avatar)).toBe(200);
  });

  it("keeps a newer photo when an appeal succeeds", async () => {
    const [modA, modB] = [await moderator(), await moderator()];
    const r = await reported(modA);
    await r.decide({ action: "warn", rule: 1, removePhotos: [r.id("avatar"), r.id("banner")] });
    expect(await me(r.person.auth)).toMatchObject({ avatarUrl: null, bannerUrl: null });
    const newer = await setPhoto(r.person.auth, "avatar");
    const [n] = await notices(r.person.auth);
    await req("POST", "/v1/appeals", r.person.auth, { actionId: n.moderation.actionId, statement: "Neither of these broke a rule." });
    const [ap] = (await req("GET", "/v1/communities/ug/mod/appeals", modB.auth)).json().data;
    await req("POST", `/v1/mod/appeals/${ap.id}/decision`, modB.auth, { decision: "overturned" });
    expect(await me(r.person.auth)).toMatchObject({ avatarUrl: newer, bannerUrl: r.banner });
    expect((await notices(r.person.auth))[0]).toMatchObject({ type: "appeal", moderation: { about: "user", removedPhotos: ["avatar", "banner"] } });
  });

  it("won't remove a photo the moderator hasn't seen, and leaves the case open", async () => {
    const mod = await moderator();
    const r = await reported(mod);
    const newer = await setPhoto(r.person.auth, "avatar");
    expect((await r.decide({ action: "remove", rule: 1, removePhotos: [r.id("avatar")] })).statusCode).toBe(422);
    expect((await me(r.person.auth)).avatarUrl).toBe(newer);
    expect((await req("GET", "/v1/communities/ug/mod/cases", mod.auth)).json().data).toHaveLength(1);
    expect(await notices(r.person.auth)).toEqual([]);
    expect((await r.decide({ action: "no_action", removePhotos: [r.id("banner")] })).statusCode).toBe(422);
  });

  it("only works on account reports about members, by moderators", async () => {
    const mod = await moderator();
    const r = await reported(mod);
    const body = { action: "remove", rule: 1, removePhotos: [r.id("avatar")] };
    expect((await req("POST", `/v1/mod/cases/${r.case.id}/actions`, r.reporter.auth, body)).statusCode).toBe(403);

    const post = (await req("POST", "/v1/communities/ug/posts", r.person.auth, { body: "hello" })).json().data;
    await req("POST", "/v1/reports", r.reporter.auth, { community: "ug", targetType: "post", targetId: post.id, reason: "spam" });
    const outsider = await signup(env);
    await req("POST", "/v1/reports", r.reporter.auth, { community: "ug", targetType: "user", targetId: outsider.id, reason: "spam" });
    const cases = (await req("GET", "/v1/communities/ug/mod/cases", mod.auth)).json().data;
    const others = cases.filter((c: { id: string }) => c.id !== r.case.id);
    expect(others).toHaveLength(2);
    for (const c of others) {
      expect(c.target.photos).toEqual([]);
      expect((await req("POST", `/v1/mod/cases/${c.id}/actions`, mod.auth, body)).statusCode).toBe(422);
    }
  });

  it("deletes removed photos for good after the appeal window, unless an appeal is open", async () => {
    const mod = await moderator();
    const r = await reported(mod);
    await r.decide({ action: "remove", rule: 1, removePhotos: [r.id("avatar")] });
    const at = (days: number) => new Date(env.clock.now.getTime() + days * DAY);
    expect(await sweepRemovedPhotos(env.sql, env.storage, at(29))).toBe(0);
    const [n] = await notices(r.person.auth);
    await req("POST", "/v1/appeals", r.person.auth, { actionId: n.moderation.actionId, statement: "Please look at this again." });
    expect(await sweepRemovedPhotos(env.sql, env.storage, at(31))).toBe(0);
    await env.sql`UPDATE appeals SET status = 'upheld'`;
    expect(await sweepRemovedPhotos(env.sql, env.storage, at(31))).toBe(1);
    expect(env.storage.files.size).toBe(1); // the banner stays
    const detail = (await req("GET", `/v1/mod/cases/${r.case.id}`, mod.auth)).json().data;
    expect(detail.actions[0]).toMatchObject({ removedPhotos: ["avatar"], removedMedia: [] });
  });
});
