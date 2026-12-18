import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { extractHashtags, extractLinks, extractMentions, splitEntities } from "@voiceap/shared";
import { fetchLinks, readPreview, sweepLinks } from "../src/lib/links.js";
import { processLinkImage } from "../src/lib/media.js";
import { cleanUrl, isPublicAddress, webFetcher } from "../src/lib/web.js";
import { setupTestEnv, signup, ugMember } from "./helpers.js";

type Auth = Record<string, string>;
const html = (url: string, body: string, type = "text/html; charset=utf-8") => ({ url, type, body: Buffer.from(body) });
const picture = (w = 1200, h = 630) => sharp({ create: { width: w, height: h, channels: 3, background: "green" } }).jpeg().toBuffer();

describe("links in voices", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE", url: string, auth: Auth = {}, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const post = async (auth: Auth, body: string, extra = {}) => {
    const r = await req("POST", "/v1/communities/ug/posts", auth, { body, ...extra });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data;
  };
  const load = async (auth: Auth, id: string) => (await req("GET", `/v1/posts/${id}`, auth)).json().data;
  const work = (ms = 0) => fetchLinks(env, new Date(env.clock.now.getTime() + ms));
  const NEWS = "https://news.example.com/fees";
  async function newsPage() {
    env.pages.set(NEWS, html(NEWS, `<head><title>x</title><meta property="og:title" content="Fees &amp; halls"><meta name="description" content="What changed"><meta property="og:image" content="/pic.jpg"></head>`));
    env.pages.set("https://news.example.com/pic.jpg", { url: "", type: "image/jpeg", body: await picture() });
  }

  it("adds a card with our own copy of the picture, shared by later voices", async () => {
    await newsPage();
    const a = await ugMember(env);
    const p = await post(a.auth, `Read this ${NEWS}#top.`);
    expect(p.link).toBeNull(); // posting never waits for the other site
    expect(await work()).toBe(1);
    const { link } = await load(a.auth, p.id);
    expect(link).toMatchObject({ url: NEWS, host: "news.example.com", title: "Fees & halls", description: "What changed" });
    expect(link.imageUrl).toMatch(/^\/v1\/media\/[\w-]{32}\/link$/);
    const img = await req("GET", link.imageUrl);
    expect(img.headers["content-type"]).toBe("image/webp");
    expect(await sharp(img.rawPayload).metadata()).toMatchObject({ width: 800, height: 420 });

    const again = await post(a.auth, NEWS);
    expect(again.link.title).toBe("Fees & halls");
    expect(await work()).toBe(0);

    await req("DELETE", `/v1/posts/${p.id}`, a.auth);
    expect((await req("GET", link.imageUrl)).statusCode).toBe(200); // still on the second voice
    await req("DELETE", `/v1/posts/${again.id}`, a.auth);
    expect((await req("GET", link.imageUrl)).statusCode).toBe(404);
    expect(await sweepLinks(env.sql, env.storage, new Date(env.clock.now.getTime() + 25 * 3_600_000))).toBe(1);
    expect(env.storage.files.size).toBe(0);
  });

  it("tries again after a temporary problem, then gives up", async () => {
    const a = await ugMember(env);
    const p = await post(a.auth, NEWS);
    env.pages.set(NEWS, new Error("answered 503"));
    expect(await work()).toBe(1);
    expect(await work()).toBe(0);
    await newsPage();
    expect(await work(6 * 60_000)).toBe(1);
    expect((await load(a.auth, p.id)).link.title).toBe("Fees & halls");

    env.pages.set("https://down.example.com/", new Error("timeout"));
    await post(a.auth, "https://down.example.com");
    for (const min of [0, 6, 12, 18]) await work(min * 60_000);
    expect(env.web.asked.filter((u) => u.includes("down"))).toHaveLength(3);
  });

  it("shows no card for pages with nothing to say, photos, or quotes", async () => {
    const a = await ugMember(env);
    const missing = await post(a.auth, "https://gone.example.com/x");
    await work();
    expect((await load(a.auth, missing.id)).link).toBeNull();
    const quote = await post(a.auth, NEWS, { quoteOfId: missing.id });
    expect(await work()).toBe(0);
    expect((await load(a.auth, quote.id)).link).toBeNull();
  });

  it("previews a link while writing, for members only, with a limit", async () => {
    await newsPage();
    const a = await ugMember(env);
    const preview = (auth: Auth, url: string) => req("POST", "/v1/links/preview", auth, { url });
    const { data } = (await preview(a.auth, NEWS)).json();
    expect(data.title).toBe("Fees & halls");
    expect((await req("GET", data.imageUrl)).statusCode).toBe(200);
    expect((await req("GET", data.imageUrl.split("?")[0])).statusCode).toBe(404); // not on a voice yet
    expect((await post(a.auth, NEWS)).link.title).toBe("Fees & halls"); // there at once when posted
    expect((await preview(a.auth, "http://localhost:5544/")).json()).toEqual({ data: null });
    expect((await preview((await signup(env)).auth, NEWS)).statusCode).toBe(403);
    let last = 200;
    for (let i = 0; i < 60; i++) last = (await preview(a.auth, NEWS)).statusCode;
    expect(last).toBe(429);
  });

  it("still shows moderators the card on a removed voice", async () => {
    await newsPage();
    const [a, mod] = [await ugMember(env), await ugMember(env)];
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${mod.id}`;
    const p = await post(a.auth, NEWS);
    await work();
    const { link } = await load(a.auth, p.id);
    await req("POST", "/v1/reports", mod.auth, { targetType: "post", targetId: p.id, reason: "spam" });
    await env.sql`UPDATE posts SET moderation_state = 'removed' WHERE id = ${p.id}`;
    expect((await req("GET", link.imageUrl)).statusCode).toBe(404);
    const [c] = (await req("GET", "/v1/communities/ug/mod/cases", mod.auth)).json().data;
    expect(c.target.post.link).toMatchObject({ url: NEWS, title: "Fees & halls" });
    expect((await req("GET", c.target.post.link.imageUrl)).statusCode).toBe(200);
  });
});

describe("finding links", () => {
  it("handles punctuation, brackets and www", () => {
    expect(extractLinks("(see https://ug.edu.gh). Or www.ug.edu.gh/a, https://en.wikipedia.org/wiki/Legon_(town)!")).toEqual(
      ["https://ug.edu.gh", "https://www.ug.edu.gh/a", "https://en.wikipedia.org/wiki/Legon_(town)"]);
    expect(extractLinks("ama.k said hi. http://localhost https://ug.edu.gh@evil.com javascript:alert(1)")).toEqual([]);
  });
  it("doesn't find hashtags or mentions inside links", () => {
    const text = "#Real @ama_k https://x.com/@kofi_m/#fake";
    expect(extractHashtags(text)).toEqual(["real"]);
    expect(extractMentions(text)).toEqual(["ama_k"]);
    expect(splitEntities(text).at(-1)).toEqual({ text: "https://x.com/@kofi_m/#fake", link: "https://x.com/@kofi_m/#fake" });
    expect(splitEntities(text).map((p) => p.text).join("")).toBe(text);
  });
});

describe("reading a page", () => {
  const read = (body: string, type?: string) => readPreview(html("https://a.example.com/x/y", body, type));
  it("uses ordinary tags when there are no social ones, and tidies the text", () => {
    expect(read("<title>\n Hello\u202E   world </title><svg><title>no</title></svg>")).toEqual({ title: "Hello world", description: null, image: null });
    expect(read(`<title>${"a".repeat(500)}</title>`)!.title).toHaveLength(200);
    expect(read("<p>nothing</p>")).toBeNull();
  });
  it("reads other character sets and relative pictures", () => {
    const page = { url: "https://a.example.com/x/y", type: "text/html; charset=iso-8859-1", body: Buffer.from('<title>Café</title><meta property="og:image" content="../p.png">', "latin1") };
    expect(readPreview(page)).toEqual({ title: "Café", description: null, image: "https://a.example.com/p.png" });
  });
  it("stays fast on hostile pages", () => {
    const t = performance.now();
    for (const s of ["<meta ", "<!--", "<title>", "<"]) read(s.repeat(100_000).slice(0, 512 * 1024));
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe("link pictures", () => {
  it("shows tall pictures whole on white, and skips icons and junk", async () => {
    const tall = await processLinkImage(await picture(400, 800));
    const { data, info } = await sharp(tall!).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([800, 420]);
    expect(data[0]).toBeGreaterThan(245); // white at the side, not cropped green
    expect(await processLinkImage(await picture(64, 64))).toBeNull();
    expect(await processLinkImage(Buffer.from("<svg/>"))).toBeNull();
  });
});

describe("staying out of private networks", () => {
  it("only accepts public addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
      "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "nonsense"]) expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ["8.8.8.8", "197.255.125.10", "2606:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
  });
  it("refuses odd addresses", () => {
    for (const u of ["http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://localhost/", "http://db/", "http://x.internal/", "https://a.com:8443/", "https://u:p@a.com/", "ftp://a.com/", "file:///etc/passwd"]) expect(cleanUrl(u), u).toBeNull();
    expect(cleanUrl("HTTPS://UG.edu.gh/A#b")).toBe("https://ug.edu.gh/A");
  });

  let server: Server | undefined;
  afterEach(() => { server?.closeAllConnections(); server?.close(); server = undefined; });
  const serve = async (handler: RequestListener) => {
    server = createServer(handler);
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    return `http://localhost:${(server.address() as AddressInfo).port}`;
  };
  const any = { clean: (u: string) => u };

  it("refuses a name that points inside, without connecting", async () => {
    let hits = 0;
    const base = await serve((_q, r) => { hits++; r.end(); });
    expect(await webFetcher(any).get(`${base}/`, { accept: "html" })).toBeNull();
    expect(hits).toBe(0);
  });

  it("checks every redirect, and limits how many, how big and how long", async () => {
    const base = await serve((q, r) => {
      const go = (to: string) => r.writeHead(302, { location: to }).end();
      if (q.url === "/ok") return go("/page");
      if (q.url === "/inside") return go("http://169.254.169.254/latest/meta-data");
      if (q.url === "/loop") return go("/loop");
      if (q.url === "/slow") return; // never answers
      if (q.url === "/pdf") return r.writeHead(200, { "content-type": "application/pdf" }).end("x");
      if (q.url === "/bomb") return r.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end(gzipSync(Buffer.alloc(50 * 1024 * 1024, "a")));
      if (q.url === "/bigpic") return r.writeHead(200, { "content-type": "image/png" }).end(Buffer.alloc(6 * 1024 * 1024));
      r.writeHead(200, { "content-type": "text/html" }).end("<title>hi</title>");
    });
    const local = (ip: string) => ip === "127.0.0.1" || ip === "::1";
    const web = webFetcher({ allow: local, clean: (u) => (u.startsWith(base) ? u : cleanUrl(u)), timeoutMs: 700 });
    expect(await web.get(`${base}/ok`, { accept: "html" })).toMatchObject({ url: `${base}/page` });
    expect((await web.get(`${base}/bomb`, { accept: "html" }))!.body).toHaveLength(512 * 1024);
    for (const [path, accept] of [["/inside", "html"], ["/loop", "html"], ["/pdf", "html"], ["/bigpic", "image"]] as const) expect(await web.get(base + path, { accept }), path).toBeNull();
    await expect(web.get(`${base}/slow`, { accept: "html" })).rejects.toThrow();
  });
});
