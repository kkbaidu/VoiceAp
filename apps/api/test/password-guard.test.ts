import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { networkOf, sweepAttempts } from "../src/lib/password-guard.js";
import { codeFromMail, config, setupTestEnv, signup } from "./helpers.js";

const RIGHT = "correct horse battery";
const MIN = 60_000;

describe("wrong passwords", () => {
  const env = setupTestEnv();
  const login = (email: string, password = "wrong password", remoteAddress = "10.0.0.1", headers = {}) =>
    env.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password }, remoteAddress, headers });
  const later = (ms: number) => { env.clock.now = new Date(env.clock.now.getTime() + ms); };
  const wrong = async (email: string, n: number, ip?: string) => {
    for (let i = 0; i < n; i++) expect((await login(email, undefined, ip)).statusCode).toBe(401);
  };
  /** Rows as if these guesses had been made, since making hundreds is slow. */
  const copies = (n: number, set: { email?: boolean; ip?: boolean }) => env.sql`
    INSERT INTO password_attempts (id, email_hash, ip_hash, created_at)
    SELECT gen_random_uuid(), CASE WHEN ${!!set.email} THEN email_hash ELSE 'e' || i END, CASE WHEN ${!!set.ip} THEN ip_hash ELSE 'i' || i END, created_at
    FROM (SELECT * FROM password_attempts LIMIT 1) a, generate_series(1, ${n}::int) i`;

  it("locks after 10 from one network, even for the right one, then opens again", async () => {
    const a = await signup(env);
    const email = `${a.handle}@gmail.com`;
    await wrong(email, 10);
    later(5 * MIN);
    const locked = await login(email.toUpperCase(), RIGHT);
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error).toMatchObject({ code: "rate_limited", message: "Too many wrong passwords. Try again in 10 minutes, or reset your password." });
    // The owner, somewhere else, still gets in. So does anyone already signed in.
    expect((await login(email, RIGHT, "10.0.0.2")).statusCode).toBe(200);
    expect((await env.app.inject({ method: "GET", url: "/v1/me", headers: a.auth })).statusCode).toBe(200);
    expect((await login(email, RIGHT)).statusCode).toBe(429);
    later(10 * MIN);
    expect((await login(email, RIGHT)).statusCode).toBe(200);
  });

  it("starts over after signing in", async () => {
    const email = `${(await signup(env)).handle}@gmail.com`;
    await wrong(email, 9);
    expect((await login(email, RIGHT)).statusCode).toBe(200);
    await wrong(email, 10);
    expect((await login(email, RIGHT)).statusCode).toBe(429);
  });

  it("can't be beaten by guessing all at once", async () => {
    const email = `${(await signup(env)).handle}@gmail.com`;
    const codes = (await Promise.all(Array.from({ length: 30 }, () => login(email)))).map((r) => r.statusCode);
    expect(codes.filter((c) => c === 401).length).toBeLessThanOrEqual(10);
    expect(codes.filter((c) => c !== 401 && c !== 429)).toEqual([]);
  });

  it("looks the same for an address without an account, and stores neither address", async () => {
    const email = `${(await signup(env)).handle}@gmail.com`;
    for (let i = 0; i < 11; i++) {
      const [x, y] = [await login(email), await login("nobody@gmail.com")];
      expect(y.statusCode).toBe(x.statusCode);
      expect(y.json()).toEqual(x.json());
    }
    const rows = JSON.stringify(await env.sql`SELECT * FROM password_attempts`);
    expect(rows).not.toMatch(/gmail|10\.0\.0\.1/);
  });

  it("limits one account across many networks", async () => {
    const email = `${(await signup(env)).handle}@gmail.com`;
    await wrong(email, 1);
    await copies(48, { email: true });
    await wrong(email, 1, "10.0.0.2");
    expect((await login(email, RIGHT, "10.0.0.3")).statusCode).toBe(429);
    later(60 * MIN);
    expect((await login(email, RIGHT, "10.0.0.3")).statusCode).toBe(200);
  });

  it("limits one network across many accounts, without stopping others", async () => {
    const email = `${(await signup(env)).handle}@gmail.com`;
    await wrong("nobody@gmail.com", 1);
    await copies(298, { ip: true });
    await wrong("somebody@gmail.com", 1);
    const r = await login(email, RIGHT);
    expect(r.statusCode).toBe(429);
    expect(r.json().error.message).toBe("Too many wrong passwords from this network. Try again in 15 minutes.");
    expect((await login(email, RIGHT, "10.0.0.2")).statusCode).toBe(200);
  });

  it("lets the owner back in by resetting the password", async () => {
    const email = `${(await signup(env)).handle}@gmail.com`;
    await wrong(email, 10);
    await env.app.inject({ method: "POST", url: "/v1/auth/password/forgot", payload: { email } });
    const r = await env.app.inject({ method: "POST", url: "/v1/auth/password/reset", payload: { email, code: codeFromMail(env, email), password: "a brand new password" } });
    expect(r.statusCode).toBe(204);
    expect((await login(email, "a brand new password")).statusCode).toBe(200);
  });

  it("counts guesses on the delete-account screen too", async () => {
    const a = await signup(env);
    const del = (password: string) => env.app.inject({ method: "POST", url: "/v1/me/delete", headers: a.auth, payload: { password }, remoteAddress: "10.0.0.1" });
    for (let i = 0; i < 5; i++) expect((await del("wrong")).statusCode).toBe(422);
    await wrong(`${a.handle}@gmail.com`, 5);
    expect((await del(RIGHT)).statusCode).toBe(429);
  });

  it("only believes our own proxies about where a request came from", async () => {
    const email = `${(await signup(env)).handle}@gmail.com`;
    for (let i = 0; i < 10; i++) await login(email, undefined, undefined, { "x-forwarded-for": `1.2.3.${i}` });
    expect((await login(email, RIGHT, undefined, { "x-forwarded-for": "9.9.9.9" })).statusCode).toBe(429);

    const behind = buildApp({ web: env.web, config: { ...config, TRUSTED_PROXIES: "10.9.0.0/16" }, sql: env.sql, mailer: env.mailer, storage: env.storage, now: () => env.clock.now });
    const via = (xff: string, password: string, remoteAddress = "10.9.0.1") => behind.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password }, remoteAddress, headers: { "x-forwarded-for": xff } });
    // The proxy adds the real address last; whatever comes before it was made up by the caller.
    for (let i = 0; i < 10; i++) expect((await via(`1.2.3.${i}, 5.5.5.5`, "wrong password")).statusCode).toBe(401);
    expect((await via("8.8.8.8, 5.5.5.5", RIGHT)).statusCode).toBe(429);
    // Going around the proxy and claiming another address doesn't work either.
    for (let i = 0; i < 10; i++) await via(`1.2.3.${i}`, "wrong password", "7.7.7.7");
    expect((await via("9.9.9.9", RIGHT, "7.7.7.7")).statusCode).toBe(429);
    expect((await via("6.6.6.6", RIGHT)).statusCode).toBe(200);
    await behind.close();
  });

  it("forgets old guesses", async () => {
    await wrong("nobody@gmail.com", 1);
    later(30 * MIN);
    await wrong("nobody@gmail.com", 1);
    later(31 * MIN);
    await sweepAttempts(env.sql, env.clock.now);
    expect(await env.sql`SELECT 1 FROM password_attempts`).toHaveLength(1);
  });

  it("treats an IPv6 /64 as one network", () => {
    expect(networkOf("::ffff:10.1.2.3")).toBe("10.1.2.3");
    expect(networkOf("10.1.2.3")).toBe("10.1.2.3");
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(networkOf("2001:0db8:0:0:ffff:1:2:3")).toBe("2001:db8:0:0::/64");
    expect(networkOf("2001:db8:0:1::1")).not.toBe(networkOf("2001:db8::1"));
    expect(networkOf("::1")).toBe("0:0:0:0::/64");
  });
});
