import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import type { ScreenReason } from "@voiceap/shared";
import { loadConfig } from "../src/config.js";
import { openaiScanner } from "../src/lib/openai.js";
import { scanPhotos } from "../src/lib/photo-scan.js";
import { makeModerator, setupTestEnv, ugMember } from "./helpers.js";

type Auth = Record<string, string>;
const MIN = 60_000;

describe("OpenAI's photo check", () => {
  const jpeg = Buffer.from("a photo");
  const answer = (status: number, body: unknown) => {
    const asked: { url: string; init: RequestInit }[] = [];
    const scanner = openaiScanner("sk-secret", { fetch: (async (url: string, init: RequestInit) => { asked.push({ url, init }); return new Response(JSON.stringify(body), { status }); }) as typeof fetch });
    return { asked, scan: () => scanner.scan(jpeg) };
  };
  const categories = (on: string[]) => ({ results: [{ categories: Object.fromEntries(["sexual", "sexual/minors", "hate", "violence", "violence/graphic", "self-harm", "self-harm/intent"].map((c) => [c, on.includes(c)])) }] });

  it("sends the photo alone and reads the answer", async () => {
    const a = answer(200, categories(["violence", "violence/graphic", "self-harm/intent"]));
    expect(await a.scan()).toEqual(["graphic", "self_harm"]);
    expect(a.asked[0]!.url).toBe("https://api.openai.com/v1/moderations");
    expect(JSON.parse(a.asked[0]!.init.body as string)).toEqual({ model: "omni-moderation-latest", input: [{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } }] });
    expect(await answer(200, categories([])).scan()).toEqual([]);
    expect(await answer(200, categories(["sexual"])).scan()).toEqual(["sexual"]);
  });

  it("never takes a problem for a clean photo", async () => {
    await expect(answer(429, { error: { code: "rate_limit_exceeded", message: "sk-secret" } }).scan()).rejects.toThrow(/^Photo scan answered 429 rate_limit_exceeded$/);
    for (const odd of [{}, { results: [] }, "nonsense", null]) await expect(answer(200, odd).scan()).rejects.toThrow("don't understand");
  });

  it("must be switched on, and needs a key", () => {
    const base = { DATABASE_URL: "x", JWT_SECRET: "j".repeat(32), OTP_SECRET: "o".repeat(32) };
    expect(loadConfig({ ...base, OPENAI_API_KEY: "sk" }).PHOTO_SCAN).toBe("off"); // a key alone sends nothing
    expect(() => loadConfig({ ...base, PHOTO_SCAN: "openai" })).toThrow("OPENAI_API_KEY");
  });
});

describe("checking photos", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, auth: Auth, payload?: unknown) => env.app.inject({ method, url, headers: auth, payload: payload as object });
  /** What the fake check says about a photo, by its colour. */
  const SAYS: Record<string, ScreenReason[]> = { red: ["graphic"], pink: ["sexual"], blue: [] };
  let seen: Buffer[], broken: boolean;
  beforeEach(() => { seen = []; broken = false; });
  const scanner = {
    async scan(jpeg: Buffer) {
      if (broken) throw new Error("service down");
      seen.push(jpeg);
      const { r, g, b } = (await sharp(jpeg).stats()).dominant;
      return r > 200 ? (g > 100 ? SAYS.pink! : SAYS.red!) : b > 100 ? SAYS.blue! : [];
    },
  };
  const scan = () => scanPhotos({ sql: env.sql, storage: env.storage, scanner }, env.clock.now);
  const later = (ms: number) => { env.clock.now = new Date(env.clock.now.getTime() + ms); };
  const upload = async (auth: Auth, background: string, purpose = "post") => {
    const r = await env.app.inject({ method: "POST", url: `/v1/media?purpose=${purpose}`, headers: { ...auth, "content-type": "image/jpeg" },
      payload: await sharp({ create: { width: 900, height: 600, channels: 3, background } }).jpeg().toBuffer() });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data.id as string;
  };
  const voice = async (auth: Auth, colours: string[], body = "Look") =>
    (await req("POST", "/v1/communities/ug/posts", auth, { body, media: await Promise.all(colours.map(async (c) => ({ id: await upload(auth, c) }))) })).json().data.id as string;
  const setPhotos = async (auth: Auth, photos: object) => expect((await req("PATCH", "/v1/me/profile", auth, photos)).statusCode).toBe(200);
  const moderator = async () => { const m = await ugMember(env); await makeModerator(env, m.id); return m; };
  const queue = async (auth: Auth) => (await req("GET", "/v1/communities/ug/mod/cases", auth)).json().data;

  it("asks moderators to look, and leaves the voice up", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    const id = await voice(a.auth, ["blue", "#ff80c0"]);
    expect(await queue(mod.auth)).toEqual([]);
    expect(await scan()).toBe(2);
    const [c] = await queue(mod.auth);
    expect(c).toMatchObject({ reportCount: 0, severity: 3, autoHidden: false, target: { post: { id, state: "visible" } }, flags: [{ reason: "sexual", matched: "Photo 2 may show nudity or sexual content." }] });
    expect((await req("GET", `/v1/posts/${id}`, a.auth)).statusCode).toBe(200);
    expect(await scan()).toBe(0); // once each
    expect((await sharp(seen[0]!).metadata())).toMatchObject({ format: "jpeg", width: 800 }); // the small one
  });

  it("finds nothing in an ordinary photo, and waits until a photo is used", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    await upload(a.auth, "red"); // never posted
    expect(await scan()).toBe(0);
    await voice(a.auth, ["blue"]);
    expect(await scan()).toBe(1);
    expect(await queue(mod.auth)).toEqual([]);
  });

  it("joins a case the words already opened", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    await voice(a.auth, ["#ff80c0", "#ff80c1"], "Selling her nudes, DM");
    await scan();
    const cases = await queue(mod.auth);
    expect(cases).toHaveLength(1);
    const lines = cases[0].flags[0].matched.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines.slice(1).sort()).toEqual(["Photo 1 may show nudity or sexual content.", "Photo 2 may show nudity or sexual content."]);
  });

  it("checks profile photos and banners, unless they've been replaced", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    await setPhotos(a.auth, { avatarMediaId: await upload(a.auth, "red", "avatar") });
    await setPhotos(a.auth, { avatarMediaId: await upload(a.auth, "blue", "avatar"), bannerMediaId: await upload(a.auth, "red", "banner") });
    expect(await scan()).toBe(2);
    expect(await queue(mod.auth)).toMatchObject([{ target: { type: "user", user: { handle: a.handle } }, flags: [{ reason: "graphic", matched: "The banner may show violence or injuries." }] }]);
  });

  it("keeps trying when the service is down, less and less often", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    await voice(a.auth, ["red"]);
    broken = true;
    await expect(scan()).rejects.toThrow("service down");
    expect(await scan()).toBe(0); // not yet
    later(MIN);
    await expect(scan()).rejects.toThrow("service down");
    later(MIN);
    expect(await scan()).toBe(0); // two minutes this time
    broken = false;
    later(MIN);
    expect(await scan()).toBe(1);
    expect(await queue(mod.auth)).toHaveLength(1);
    await env.sql`UPDATE media SET scanned_at = NULL, scan_attempts = 100, scan_after = '-infinity'`;
    broken = true;
    await expect(scan()).rejects.toThrow("service down");
    later(60 * MIN);
    broken = false;
    expect(await scan()).toBe(1); // never longer than an hour
  });

  it("never sends photos from a child safety case, or deleted voices", async () => {
    const [a, b] = [await ugMember(env), await ugMember(env)];
    const reported = await voice(a.auth, ["red"]);
    await req("POST", "/v1/reports", b.auth, { targetType: "post", targetId: reported, reason: "child_safety" });
    const deleted = await voice(a.auth, ["red"]);
    await req("DELETE", `/v1/posts/${deleted}`, a.auth);
    await setPhotos(a.auth, { avatarMediaId: await upload(a.auth, "red", "avatar") });
    await req("POST", "/v1/reports", b.auth, { targetType: "user", targetId: a.id, reason: "child_safety" });
    expect(await scan()).toBe(0);
    expect(seen).toHaveLength(0);
  });

  it("says nothing if the voice is deleted while its photo is being checked", async () => {
    const [a, mod] = [await ugMember(env), await moderator()];
    const id = await voice(a.auth, ["red"]);
    const slow = { async scan() { await req("DELETE", `/v1/posts/${id}`, a.auth); return ["graphic"] as ScreenReason[]; } };
    await scanPhotos({ sql: env.sql, storage: env.storage, scanner: slow }, env.clock.now);
    expect(await queue(mod.auth)).toEqual([]);
  });

  it("lets people report violent photos too", async () => {
    const [a, b, mod] = [await ugMember(env), await ugMember(env), await moderator()];
    expect((await req("POST", "/v1/reports", b.auth, { targetType: "post", targetId: await voice(a.auth, ["blue"]), reason: "graphic" })).statusCode).toBe(201);
    expect(await queue(mod.auth)).toMatchObject([{ severity: 3, reasons: [{ reason: "graphic", count: 1 }] }]);
  });
});
