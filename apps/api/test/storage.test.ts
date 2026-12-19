import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { deleteFiles, filePath } from "../src/lib/files.js";
import { newMediaKey, sweepUnusedMedia } from "../src/lib/media.js";
import { s3Storage } from "../src/lib/s3.js";
import { setupTestEnv, ugMember } from "./helpers.js";

const O = { endpoint: "https://store.example", region: "auto", bucket: "photos", accessKeyId: "AKIDEXAMPLE", secretAccessKey: "very-secret" };
const PATH = filePath(newMediaKey(), "feed");
const xml = (code: string) => `<?xml version="1.0"?><Error><Code>${code}</Code></Error>`;

/** Answers each request with the next reply; an Error means no answer at all. */
function fake(...replies: (Error | [number, (string | Buffer)?])[]) {
  const asked: Request[] = [];
  const send = async (r: Request) => {
    asked.push(r);
    const next = replies.shift()!;
    if (next instanceof Error) throw next;
    return new Response(next[0] === 204 ? null : new Uint8Array(Buffer.from(next[1] ?? "")), { status: next[0] });
  };
  return { asked, storage: s3Storage(O, { fetch: send as typeof fetch, retryMs: 1 }) };
}

describe("photos in an S3 bucket", () => {
  it("signs each request, and never sends the secret", async () => {
    const photo = Buffer.from([1, 2, 3]);
    const { asked, storage } = fake([200], [200, photo], [204]);
    await storage.put(PATH, photo);
    expect(await storage.get(PATH)).toEqual(photo);
    await storage.remove(PATH);
    expect(asked.map((r) => `${r.method} ${r.url}`)).toEqual(["PUT", "GET", "DELETE"].map((m) => `${m} https://store.example/photos/${PATH}`));
    expect(asked[0]!.headers.get("content-type")).toBe("image/webp");
    expect(Buffer.from(await asked[0]!.arrayBuffer())).toEqual(photo);
    for (const r of asked) {
      expect(r.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/auto\/s3\/aws4_request/);
      expect(JSON.stringify([r.url, ...r.headers])).not.toContain("very-secret");
    }
  });

  it("tells a missing photo from a missing bucket", async () => {
    expect(await fake([404, xml("NoSuchKey")]).storage.get(PATH)).toBeNull();
    await expect(fake([404, xml("NoSuchBucket")]).storage.get(PATH)).rejects.toThrow("404 NoSuchBucket");
  });

  it("tries again when the service is busy or unreachable, but not when it says no", async () => {
    const ok = fake(new TypeError("fetch failed"), [503, xml("SlowDown")], [200, "x"]);
    expect(String(await ok.storage.get(PATH))).toBe("x");
    const down = fake([500], [500], [500], [200]);
    await expect(down.storage.put(PATH, Buffer.from("x"))).rejects.toThrow("500");
    expect(down.asked).toHaveLength(3);
    const no = fake([403, xml("AccessDenied")], [200]);
    const e = await no.storage.remove(PATH).catch((x: Error) => x) as Error;
    expect(e.message).toBe("Photo storage answered 403 AccessDenied (DELETE)");
    expect(no.asked).toHaveLength(1);
  });

  it("only ever asks for photo files", async () => {
    const { asked, storage } = fake();
    for (const path of ["../secrets", "a/b.webp", `${newMediaKey()}/../x.webp`, `${newMediaKey()}/feed.webp?acl`]) await expect(storage.get(path)).rejects.toThrow("Unsafe");
    expect(asked).toHaveLength(0);
  });

  it("must be switched on, with everything it needs", () => {
    const base = { DATABASE_URL: "x", JWT_SECRET: "j".repeat(32), OTP_SECRET: "o".repeat(32) };
    const s3 = { ...base, STORAGE_PROVIDER: "s3", S3_ENDPOINT: "https://x.r2.cloudflarestorage.com/", S3_BUCKET: "photos", S3_ACCESS_KEY_ID: "a", S3_SECRET_ACCESS_KEY: "b" };
    expect(loadConfig(base).STORAGE_PROVIDER).toBe("disk");
    expect(loadConfig(s3)).toMatchObject({ S3_ENDPOINT: "https://x.r2.cloudflarestorage.com", S3_REGION: "auto" });
    for (const key of ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) expect(() => loadConfig({ ...s3, [key]: "" }), key).toThrow("STORAGE_PROVIDER");
    expect(() => loadConfig({ ...s3, S3_ENDPOINT: "http://store.example" })).toThrow("https://");
    expect(() => loadConfig({ ...s3, S3_ENDPOINT: "http://localhost.evil.com" })).toThrow("https://");
  });
});

describe("deleting photo files", () => {
  const env = setupTestEnv();
  const HOUR = 3_600_000;
  const later = (ms: number) => new Date(env.clock.now.getTime() + ms);
  const waiting = async () => (await env.sql<{ key: string }[]>`SELECT key FROM files_to_delete`).length;
  const upload = async (auth: Record<string, string>) => env.app.inject({
    method: "POST", url: "/v1/media?purpose=post", headers: { ...auth, "content-type": "image/jpeg" },
    payload: await sharp({ create: { width: 300, height: 200, channels: 3, background: "red" } }).jpeg().toBuffer(),
  });

  it("keeps trying after an outage until they're really gone", async () => {
    const a = await ugMember(env);
    expect((await upload(a.auth)).statusCode).toBe(201);
    expect(await waiting()).toBe(0);
    const { remove } = env.storage;
    env.storage.remove = async () => { throw new Error("storage is down"); };
    await expect(sweepUnusedMedia(env.sql, env.storage, later(25 * HOUR))).rejects.toThrow("storage is down");
    expect((await env.sql`SELECT 1 FROM media`).length).toBe(0); // the record is gone, the files aren't
    expect(env.storage.files.size).toBe(2);
    env.storage.remove = remove;
    await deleteFiles(env, later(25 * HOUR + 60_000)); // too soon
    expect(env.storage.files.size).toBe(2);
    await deleteFiles(env, later(26 * HOUR));
    expect(env.storage.files.size).toBe(0);
    expect(await waiting()).toBe(0);
  });

  it("still deletes the others when one fails", async () => {
    const a = await ugMember(env);
    for (let i = 0; i < 3; i++) await upload(a.auth);
    const stuck = [...env.storage.files.keys()][0]!;
    const { remove } = env.storage;
    env.storage.remove = async (p) => { if (p === stuck) throw new Error("stuck"); return remove(p); };
    await expect(sweepUnusedMedia(env.sql, env.storage, later(25 * HOUR))).rejects.toThrow("stuck");
    expect(await waiting()).toBe(1);
    expect(env.storage.files.size).toBeLessThanOrEqual(2);
  });

  it("cleans up after an upload that fails halfway", async () => {
    const a = await ugMember(env);
    const { put } = env.storage;
    env.storage.put = async (p, data) => { if (p.includes("full")) throw new Error("storage is down"); return put(p, data); };
    expect((await upload(a.auth)).statusCode).toBe(500);
    expect((await env.sql`SELECT 1 FROM media`).length).toBe(0);
    expect(env.storage.files.size).toBe(1);
    await deleteFiles(env, later(HOUR));
    expect(env.storage.files.size).toBe(0);
  });

  it("leaves photos that are in use, or still being saved", async () => {
    const a = await ugMember(env);
    await upload(a.auth);
    await env.sql`INSERT INTO files_to_delete (key, purpose, delete_after) VALUES (${newMediaKey()}, 'post', ${later(HOUR)})`;
    await deleteFiles(env, later(HOUR / 2));
    expect(env.storage.files.size).toBe(2);
    expect(await waiting()).toBe(1);
  });

  it("lists every photo of an erased account, even when only the account is deleted", async () => {
    const a = await ugMember(env);
    await upload(a.auth);
    await env.sql`DELETE FROM users WHERE id = ${a.id}`;
    expect(await waiting()).toBe(1);
    await deleteFiles(env, env.clock.now);
    expect(env.storage.files.size).toBe(0);
  });
});
