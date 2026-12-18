import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { sweepUnusedMedia } from "../src/lib/media.js";
import { diskStorage } from "../src/lib/storage.js";
import { setupTestEnv, signup, ugMember } from "./helpers.js";

type Auth = Record<string, string>;
const picture = (width = 60, height = 40, background = "red") => sharp({ create: { width, height, channels: 3, background } });
const jpeg = (w?: number, h?: number) => picture(w, h).jpeg().toBuffer();

describe("media", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, auth: Auth = {}, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const rawUpload = (auth: Auth, data: Buffer, purpose = "post", type = "image/jpeg") =>
    env.app.inject({ method: "POST", url: `/v1/media?purpose=${purpose}`, headers: { ...auth, "content-type": type }, payload: data });
  const upload = async (auth: Auth, purpose = "post", data?: Buffer) => {
    const res = await rawUpload(auth, data ?? (await jpeg()), purpose);
    expect(res.statusCode, res.body).toBe(201);
    return res.json().data as { id: string; width: number; height: number };
  };
  const post = (auth: Auth, payload: object) => req("POST", "/v1/communities/ug/posts", auth, payload);

  it("posts photos in order with descriptions, with or without text", async () => {
    const me = await ugMember(env);
    const [a, b] = [await upload(me.auth, "post", await jpeg(3000, 1500)), await upload(me.auth)];
    expect(a).toMatchObject({ width: 1600, height: 800 }); // shrunk
    expect(b).toMatchObject({ width: 60, height: 40 }); // never enlarged

    const res = await post(me.auth, { media: [{ id: b.id }, { id: a.id, alt: "  Balme Library at night " }] });
    expect(res.statusCode, res.body).toBe(201);
    const { body, media } = res.json().data;
    expect(body).toBe("");
    expect(media.map((m: { id: string }) => m.id)).toEqual([b.id, a.id]);
    expect(media[1]).toMatchObject({ width: 1600, height: 800, alt: "Balme Library at night" });

    const feed = await env.app.inject({ url: media[1].url });
    expect(feed.headers["content-type"]).toBe("image/webp");
    expect(await sharp(feed.rawPayload).metadata()).toMatchObject({ format: "webp", width: 800, height: 400 });
    expect(await sharp((await env.app.inject({ url: media[1].fullUrl })).rawPayload).metadata()).toMatchObject({ width: 1600 });

    const timeline = (await req("GET", "/v1/communities/ug/timeline/latest", me.auth)).json().data;
    expect(timeline[0].media).toHaveLength(2);
    expect((await post(me.auth, { body: "plain" })).json().data.media).toEqual([]);
    expect((await post(me.auth, { body: "  " })).statusCode).toBe(422);
  });

  it("removes location and other metadata, and keeps photos the right way up", async () => {
    const me = await ugMember(env);
    const withGps = await picture(60, 40)
      .withExif({ IFD0: { Make: "SecretPhone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "5/1 39/1 0/1" } })
      .withMetadata({ orientation: 6 })
      .jpeg().toBuffer();
    expect((await sharp(withGps).metadata()).exif).toBeDefined();
    const up = await upload(me.auth, "post", withGps);
    expect(up).toMatchObject({ width: 40, height: 60 }); // turned upright
    expect(env.storage.files.size).toBe(2);
    for (const file of env.storage.files.values()) {
      const meta = await sharp(file).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.orientation).toBeUndefined();
      expect(file.includes("SecretPhone")).toBe(false);
    }
  });

  it("goes by the file's contents, not its label", async () => {
    const me = await ugMember(env);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>');
    const gif = await picture().gif().toBuffer();
    const cut = (await jpeg(800, 800)).subarray(0, 400);
    for (const bad of [svg, gif, cut, Buffer.from("not a photo")]) expect((await rawUpload(me.auth, bad)).statusCode).toBe(422);
    expect((await rawUpload(me.auth, await jpeg(), "post", "image/svg+xml")).statusCode).toBe(415);
    expect((await rawUpload(me.auth, await jpeg(), "wallpaper")).statusCode).toBe(422);
    expect((await rawUpload(me.auth, Buffer.alloc(10 * 1024 * 1024 + 1))).statusCode).toBe(413);
    expect(env.storage.files.size).toBe(0);
  });

  it("only lets verified members upload, up to a limit", async () => {
    const outsider = await signup(env);
    expect((await rawUpload({}, await jpeg())).statusCode).toBe(401);
    expect((await rawUpload(outsider.auth, await jpeg())).statusCode).toBe(403);
    const me = await ugMember(env);
    await env.sql`INSERT INTO media (id, uploader_id, purpose, key, width, height, created_at)
      SELECT gen_random_uuid(), ${me.id}, 'post', 'k' || g, 1, 1, ${env.clock.now} FROM generate_series(1, 60) g`;
    expect((await rawUpload(me.auth, await jpeg())).statusCode).toBe(429);
  });

  it("uses each upload once, by the person who uploaded it, for its purpose", async () => {
    const me = await ugMember(env);
    const other = await ugMember(env);
    const photo = await upload(me.auth);
    const avatar = await upload(me.auth, "avatar");
    expect((await post(other.auth, { media: [{ id: photo.id }] })).statusCode).toBe(422);
    expect((await post(me.auth, { media: [{ id: avatar.id }] })).statusCode).toBe(422);
    expect((await post(me.auth, { media: [{ id: photo.id }, { id: photo.id }] })).statusCode).toBe(422);
    expect((await post(me.auth, { body: "one", media: [{ id: photo.id }] })).statusCode).toBe(201);
    expect((await post(me.auth, { body: "two", media: [{ id: photo.id }] })).statusCode).toBe(422);
    const [n] = await env.sql`SELECT count(*)::int AS n FROM posts`; // failed posts leave nothing behind
    expect(n!.n).toBe(1);
    const five = Array.from({ length: 5 }, () => ({ id: crypto.randomUUID() }));
    expect((await post(me.auth, { media: five })).statusCode).toBe(422);
  });

  it("stops serving photos that are unused, deleted or hidden, except to moderators", async () => {
    const author = await ugMember(env);
    const mod = await ugMember(env);
    const reporter = await ugMember(env);
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${mod.id}`;

    const photo = await upload(author.auth);
    const [row] = await env.sql`SELECT key FROM media WHERE id = ${photo.id}`;
    expect((await env.app.inject({ url: `/v1/media/${row!.key}/feed` })).statusCode).toBe(404); // not posted yet
    const voice = (await post(author.auth, { media: [{ id: photo.id }] })).json().data;
    const { url } = voice.media[0];
    expect((await env.app.inject({ url })).statusCode).toBe(200);
    expect((await env.app.inject({ url: url.replace("/feed", "/avatar") })).statusCode).toBe(404);

    const report = await req("POST", "/v1/reports", reporter.auth, { community: "ug", targetType: "post", targetId: voice.id, reason: "child_safety" });
    expect(report.statusCode, report.body).toBe(201); // hides it at once
    expect((await env.app.inject({ url })).statusCode).toBe(404);

    const [c] = (await req("GET", "/v1/communities/ug/mod/cases", mod.auth)).json().data;
    const signed = c.target.post.media[0].url as string;
    const seen = await env.app.inject({ url: signed });
    expect(seen.statusCode).toBe(200);
    expect(seen.headers["cache-control"]).toContain("no-store");
    const detail = (await req("GET", `/v1/mod/cases/${c.id}`, mod.auth)).json().data;
    expect((await env.app.inject({ url: detail.target.post.media[0].fullUrl })).statusCode).toBe(200);

    expect((await env.app.inject({ url: `${signed.slice(0, -3)}abc` })).statusCode).toBe(404); // forged
    env.clock.now = new Date(env.clock.now.getTime() + 61 * 60_000);
    expect((await env.app.inject({ url: signed })).statusCode).toBe(404); // expired
  });

  it("stops serving a deleted voice's photos", async () => {
    const me = await ugMember(env);
    const voice = (await post(me.auth, { media: [{ id: (await upload(me.auth)).id }] })).json().data;
    await req("DELETE", `/v1/posts/${voice.id}`, me.auth);
    expect((await env.app.inject({ url: voice.media[0].url })).statusCode).toBe(404);
  });

  it("sets, replaces and removes the avatar and banner", async () => {
    const me = await ugMember(env, "ama_k");
    const first = await upload(me.auth, "avatar", await jpeg(900, 300));
    expect(first).toMatchObject({ width: 400, height: 400 });
    const banner = await upload(me.auth, "banner");
    const one = (await req("PATCH", "/v1/me/profile", me.auth, { avatarMediaId: first.id, bannerMediaId: banner.id })).json().data;
    expect((await env.app.inject({ url: one.avatarUrl })).statusCode).toBe(200);
    expect((await env.app.inject({ url: one.bannerUrl })).statusCode).toBe(200);
    const voice = (await post(me.auth, { body: "hi" })).json().data;
    expect(voice.author.avatarUrl).toBe(one.avatarUrl);

    const second = await upload(me.auth, "avatar");
    const two = (await req("PATCH", "/v1/me/profile", me.auth, { avatarMediaId: second.id })).json().data;
    expect(two.avatarUrl).not.toBe(one.avatarUrl);
    expect(two.bannerUrl).toBe(one.bannerUrl); // untouched
    expect((await env.app.inject({ url: one.avatarUrl })).statusCode).toBe(404);
    expect(env.storage.files.size).toBe(2); // the old file is deleted too

    expect((await req("PATCH", "/v1/me/profile", me.auth, { avatarMediaId: null })).json().data.avatarUrl).toBeNull();
    const other = await ugMember(env);
    const theirs = await upload(other.auth, "avatar");
    expect((await req("PATCH", "/v1/me/profile", me.auth, { avatarMediaId: theirs.id })).statusCode).toBe(422);
  });

  it("sweeps uploads nobody used after a day", async () => {
    const me = await ugMember(env);
    const used = await upload(me.auth);
    await upload(me.auth);
    await post(me.auth, { media: [{ id: used.id }] });
    expect(await sweepUnusedMedia(env.sql, env.storage, env.clock.now)).toBe(0);
    expect(await sweepUnusedMedia(env.sql, env.storage, new Date(env.clock.now.getTime() + 25 * 3_600_000))).toBe(1);
    expect(env.storage.files.size).toBe(2);
  });

  it("stores files on disk inside its folder only", async () => {
    const dir = await mkdtemp(join(tmpdir(), "voiceap-media-"));
    try {
      const disk = diskStorage(dir);
      const path = `${"a".repeat(32)}/feed.webp`;
      expect(await disk.get(path)).toBeNull();
      await disk.put(path, Buffer.from("x"));
      expect(String(await disk.get(path))).toBe("x");
      await disk.remove(path);
      expect(await disk.get(path)).toBeNull();
      await expect(disk.get("../../etc/passwd")).rejects.toThrow("Unsafe");
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});
