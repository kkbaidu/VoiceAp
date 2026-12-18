import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { setupTestEnv, signup, ugMember } from "./helpers.js";

type Auth = Record<string, string>;

describe("sharing voices by link", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE" | "PATCH", url: string, auth: Auth = {}, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  const post = async (auth: Auth, body: string, extra = {}) => {
    const r = await req("POST", "/v1/communities/ug/posts", auth, { body, shareable: true, ...extra });
    expect(r.statusCode, r.body).toBe(201);
    return r.json().data;
  };
  const share = (auth: Auth, id: string) => req("POST", `/v1/posts/${id}/share`, auth);
  const link = async (auth: Auth, id: string) => {
    const r = await share(auth, id);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().data.url).toMatch(/^https:\/\/voiceap\.example\/s\/[\w-]{22}$/);
    return new URL(r.json().data.url).pathname;
  };
  const status = async (path: string) => (await req("GET", path)).statusCode;

  it("gives everyone the same link, to a page with a preview card", async () => {
    const [a, b] = [await ugMember(env), await ugMember(env)];
    const p = await post(a.auth, "Lecture moved to JQB 14 #Legon https://ug.edu.gh/news");
    expect(p.canShare).toBe(true);
    const path = await link(b.auth, p.id);
    expect(await link(a.auth, p.id)).toBe(path);
    const r = await req("GET", path);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("text/html");
    expect(r.headers["x-robots-tag"]).toBe("noindex");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).toContain(`<meta property="og:title" content="${a.handle} (@${a.handle}) on VoiceAp UG">`);
    expect(r.body).toContain('<meta property="og:description" content="Lecture moved to JQB 14 #Legon https://ug.edu.gh/news">');
    expect(r.body).toContain('<meta property="og:image" content="https://voiceap.example/share-card.png">');
    expect(r.body).toContain('<a href="https://ug.edu.gh/news" rel="noopener noreferrer nofollow ugc">');
    expect(r.body).not.toContain(b.handle);
    expect(r.body).not.toContain("@gmail.com");
    const card = await req("GET", "/share-card.png");
    expect(await sharp(card.rawPayload).metadata()).toMatchObject({ format: "png", width: 1200, height: 630 });
  });

  it("can't be used to run code on the page", async () => {
    const a = await ugMember(env);
    const evil = `"><script>alert(1)</script><img src=x onerror='alert(2)'> https://x.com/"onmouseover="a`;
    await req("PATCH", "/v1/me/profile", a.auth, { displayName: `<b>"Ama"</b>` });
    const r = await req("GET", await link(a.auth, (await post(a.auth, evil)).id));
    expect(r.body).not.toMatch(/<script|<img src=x|<b>"|"onmouseover/);
    expect(r.headers["content-security-policy"]).toMatch(/^default-src 'none'; img-src 'self'; style-src 'sha256-/);
  });

  it("keeps voices members-only unless the author allowed it", async () => {
    const a = await ugMember(env);
    const r = await req("POST", "/v1/communities/ug/posts", a.auth, { body: "members only" });
    expect(r.json().data.canShare).toBe(false);
    expect((await share(a.auth, r.json().data.id)).json().error.code).toBe("sharing_off");
  });

  it("stops for one voice, and only its author can stop it", async () => {
    const [a, b] = [await ugMember(env), await ugMember(env)];
    const p = await post(a.auth, "hello");
    const path = await link(b.auth, p.id);
    expect((await req("DELETE", `/v1/posts/${p.id}/share`, b.auth)).statusCode).toBe(404);
    expect(await status(path)).toBe(200);
    expect((await req("DELETE", `/v1/posts/${p.id}/share`, a.auth)).statusCode).toBe(204);
    expect(await status(path)).toBe(404);
    expect((await share(b.auth, p.id)).statusCode).toBe(403);
  });

  it("stops for all of someone's voices with their setting", async () => {
    const a = await ugMember(env);
    const p = await post(a.auth, "hello");
    const path = await link(a.auth, p.id);
    expect((await req("GET", "/v1/me", a.auth)).json().data.allowSharing).toBe(true);
    expect((await req("PATCH", "/v1/me/profile", a.auth, { allowSharing: false })).json().data.allowSharing).toBe(false);
    expect(await status(path)).toBe(404);
    expect((await req("GET", `/v1/posts/${p.id}`, a.auth)).json().data.canShare).toBe(false);
    await req("PATCH", "/v1/me/profile", a.auth, { allowSharing: true });
    expect(await status(path)).toBe(200);
  });

  it("closes the page for deleted, hidden and limited voices and suspended accounts", async () => {
    const a = await ugMember(env);
    const p = await post(a.auth, "hello");
    const path = await link(a.auth, p.id);
    for (const s of ["limited", "hidden", "removed"]) {
      await env.sql`UPDATE posts SET moderation_state = ${s} WHERE id = ${p.id}`;
      expect(await status(path), s).toBe(404);
    }
    await env.sql`UPDATE posts SET moderation_state = 'visible' WHERE id = ${p.id}`;
    await env.sql`UPDATE users SET status = 'suspended' WHERE id = ${a.id}`;
    expect(await status(path)).toBe(404);
    await env.sql`UPDATE users SET status = 'active' WHERE id = ${a.id}`;
    expect(await status(path)).toBe(200);
    await req("DELETE", `/v1/posts/${p.id}`, a.auth);
    expect(await status(path)).toBe(404);
    expect(await status("/s/nope")).toBe(404);
  });

  it("doesn't show a quoted voice, and only lets people who can see a voice share it", async () => {
    const [a, b] = [await ugMember(env), await ugMember(env)];
    const inner = await post(a.auth, "the inner words");
    const quote = await post(b.auth, "look at this", { quoteOfId: inner.id });
    const r = await req("GET", await link(b.auth, quote.id));
    expect(r.body).toContain("Quotes a voice that members can see");
    expect(r.body).not.toContain("the inner words");
    expect((await share((await signup(env)).auth, inner.id)).statusCode).toBe(404);
    await req("POST", `/v1/users/${b.id}/block`, a.auth);
    expect((await share(b.auth, inner.id)).statusCode).toBe(404);
  });

  it("shows photos with their descriptions", async () => {
    const a = await ugMember(env);
    const photo = await sharp({ create: { width: 300, height: 200, channels: 3, background: "red" } }).jpeg().toBuffer();
    const up = await env.app.inject({ method: "POST", url: "/v1/media?purpose=post", headers: { ...a.auth, "content-type": "image/jpeg" }, payload: photo });
    const p = await post(a.auth, "", { media: [{ id: up.json().data.id, alt: 'A "red" square' }] });
    const { body } = await req("GET", await link(a.auth, p.id));
    expect(body).toContain('<meta property="og:description" content="1 photo">');
    expect(body).toContain('alt="A &#34;red&#34; square"');
    expect(await status(/class="photo" src="([^"]+)"/.exec(body)![1]!)).toBe(200);
  });
});
