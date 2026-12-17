import { describe, expect, it } from "vitest";
import { setupTestEnv, signup } from "./helpers.js";

describe("accounts", () => {
  const env = setupTestEnv();

  it("signs up and returns tokens", async () => {
    const user = await signup(env, "ama_k");
    const me = await env.app.inject({ method: "GET", url: "/v1/me", headers: user.auth });
    expect(me.statusCode).toBe(200);
    expect(me.json().data).toMatchObject({ handle: "ama_k", displayName: "ama_k" });
  });

  it("rejects a taken handle, case-insensitively", async () => {
    await signup(env, "Kwame");
    const res = await env.app.inject({
      method: "POST", url: "/v1/auth/signup",
      payload: { email: "other@gmail.com", password: "correct horse battery", handle: "kwame", displayName: "K" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("handle_taken");
  });

  it("explains invalid sign-up fields", async () => {
    const res = await env.app.inject({
      method: "POST", url: "/v1/auth/signup",
      payload: { email: "not-an-email", password: "short", handle: "a b", displayName: "" },
    });
    expect(res.statusCode).toBe(422);
    expect(Object.keys(res.json().error.details.fields).sort()).toEqual(["displayName", "email", "handle", "password"]);
  });

  it("gives the same error for a wrong password and an unknown email", async () => {
    await signup(env, "efua");
    const wrongPw = await env.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: "efua@gmail.com", password: "nope nope nope" } });
    const noUser = await env.app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: "ghost@gmail.com", password: "nope nope nope" } });
    expect(wrongPw.statusCode).toBe(401);
    expect(noUser.json()).toEqual(wrongPw.json());
  });

  it("refresh tokens work exactly once", async () => {
    const user = await signup(env);
    const first = await env.app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: user.refreshToken } });
    expect(first.statusCode).toBe(200);
    const again = await env.app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: user.refreshToken } });
    expect(again.statusCode).toBe(401);
  });

  it("logout revokes the session's access token", async () => {
    const user = await signup(env);
    expect((await env.app.inject({ method: "POST", url: "/v1/auth/logout", headers: user.auth })).statusCode).toBe(204);
    expect((await env.app.inject({ method: "GET", url: "/v1/me", headers: user.auth })).statusCode).toBe(401);
  });

  it("requires a token for private endpoints", async () => {
    const res = await env.app.inject({ method: "GET", url: "/v1/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("unauthenticated");
  });
});
