import { describe, expect, it } from "vitest";
import { codeFromMail, setupTestEnv, signup, ugMember, verifyUg } from "./helpers.js";

type Auth = Record<string, string>;
const PASSWORD = "correct horse battery";
const ME = "/v1/me/moderator-code";
const QUEUE = "/v1/communities/ug/mod/cases";

describe("the code before moderator tools open in the app", () => {
  const env = setupTestEnv();
  const req = (method: "GET" | "POST" | "DELETE", url: string, auth: Auth, payload?: unknown) =>
    env.app.inject({ method, url, headers: auth, payload: payload as object });
  /** A moderator on a phone that hasn't been confirmed. */
  const moderator = async () => {
    const m = await ugMember(env);
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${m.id}`;
    return m;
  };
  const mailed = (handle: string) => codeFromMail(env, `${handle}@st.ug.edu.gh`);
  const confirm = async (m: { handle: string }, auth: Auth) => {
    expect((await req("POST", ME, auth)).statusCode).toBe(202);
    const r = await req("POST", `${ME}/confirm`, auth, { code: mailed(m.handle) });
    expect(r.statusCode, r.body).toBe(204);
  };
  const login = async (handle: string, password = PASSWORD) => {
    const { accessToken, refreshToken } = (await req("POST", "/v1/auth/login", {}, { email: `${handle}@gmail.com`, password })).json().data;
    return { auth: { authorization: `Bearer ${accessToken}` }, refreshToken };
  };

  it("locks every moderator endpoint until the code is entered", async () => {
    const m = await moderator();
    const id = "00000000-0000-7000-8000-000000000000";
    const all = [
      ["GET", QUEUE], ["GET", `/v1/mod/cases/${id}`], ["POST", `/v1/mod/cases/${id}/actions`],
      ["GET", "/v1/communities/ug/mod/appeals"], ["GET", `/v1/mod/appeals/${id}`], ["POST", `/v1/mod/appeals/${id}/decision`],
      ["GET", "/v1/communities/ug/mod/terms"], ["POST", "/v1/communities/ug/mod/terms"], ["DELETE", `/v1/communities/ug/mod/terms/${id}`],
    ] as const;
    for (const [method, url] of all) {
      const r = await req(method, url, m.auth, method === "POST" ? {} : undefined);
      expect(r.json().error.code, `${method} ${url}`).toBe("moderator_code_required");
    }
    expect((await req("GET", ME, m.auth)).json().data).toEqual({ needed: true, sendTo: `${m.handle[0]}•••@st.ug.edu.gh` });
    await confirm(m, m.auth);
    expect((await req("GET", ME, m.auth)).json().data.needed).toBe(false);
    for (const [method, url] of all) {
      const r = await req(method, url, m.auth, method === "POST" ? {} : undefined);
      expect(r.json().error?.code, `${method} ${url}`).not.toBe("moderator_code_required");
    }
    expect((await req("GET", QUEUE, m.auth)).statusCode).toBe(200);
  });

  it("leaves the rest of the app alone", async () => {
    const m = await moderator();
    expect((await req("POST", "/v1/communities/ug/posts", m.auth, { body: "hi" })).statusCode).toBe(201);
    const member = await ugMember(env);
    expect((await req("GET", QUEUE, member.auth)).json().error.code).toBe("forbidden");
    for (const [method, url] of [["GET", ME], ["POST", ME], ["POST", `${ME}/confirm`]] as const) {
      expect((await req(method, url, member.auth, method === "POST" ? { code: "123456" } : undefined)).statusCode).toBe(403);
      expect((await req(method, url, {}, method === "POST" ? { code: "123456" } : undefined)).statusCode).toBe(401);
    }
  });

  it("remembers the phone when its sign-in renews, but not another phone or a new sign-in", async () => {
    const m = await moderator();
    await confirm(m, m.auth);
    const renewed = (await req("POST", "/v1/auth/refresh", {}, { refreshToken: m.refreshToken })).json().data;
    expect((await req("GET", QUEUE, { authorization: `Bearer ${renewed.accessToken}` })).statusCode).toBe(200);
    const other = await login(m.handle);
    expect((await req("GET", QUEUE, other.auth)).json().error.code).toBe("moderator_code_required");
    const otherRenewed = (await req("POST", "/v1/auth/refresh", {}, { refreshToken: other.refreshToken })).json().data;
    expect((await req("GET", QUEUE, { authorization: `Bearer ${otherRenewed.accessToken}` })).json().error.code).toBe("moderator_code_required");
  });

  it("stops after five wrong codes, and limits how many are sent", async () => {
    const m = await moderator();
    await req("POST", ME, m.auth);
    const code = mailed(m.handle);
    const wrong = code === "111111" ? "222222" : "111111";
    for (let i = 0; i < 4; i++) expect((await req("POST", `${ME}/confirm`, m.auth, { code: wrong })).json().error.code).toBe("code_invalid");
    expect((await req("POST", `${ME}/confirm`, m.auth, { code: wrong })).json().error.code).toBe("code_expired");
    expect((await req("POST", `${ME}/confirm`, m.auth, { code })).json().error.code).toBe("code_expired");
    for (let i = 0; i < 4; i++) expect((await req("POST", ME, m.auth)).statusCode).toBe(202);
    expect((await req("POST", ME, m.auth)).statusCode).toBe(429);
    expect((await req("GET", QUEUE, m.auth)).json().error.code).toBe("moderator_code_required");
  });

  it("doesn't accept someone else's code, an old one, or one used before", async () => {
    const [a, b] = [await moderator(), await moderator()];
    await req("POST", ME, a.auth);
    await req("POST", ME, b.auth);
    if (mailed(a.handle) !== mailed(b.handle)) expect((await req("POST", `${ME}/confirm`, b.auth, { code: mailed(a.handle) })).statusCode).toBe(422);
    const code = mailed(a.handle);
    expect((await req("POST", `${ME}/confirm`, a.auth, { code })).statusCode).toBe(204);
    const other = await login(a.handle);
    expect((await req("POST", `${ME}/confirm`, other.auth, { code })).statusCode).toBe(410);
    await req("POST", ME, other.auth);
    env.clock.now = new Date(env.clock.now.getTime() + 11 * 60_000);
    expect((await req("POST", `${ME}/confirm`, other.auth, { code: mailed(a.handle) })).statusCode).toBe(410);
  });

  it("won't let a thief move the codes to their own UG email", async () => {
    const m = await moderator();
    const start = (email: string) => req("POST", "/v1/communities/ug/verifications", m.auth, { email });
    expect((await start("thief@st.ug.edu.gh")).statusCode).toBe(403);
    expect((await start(`${m.handle}@st.ug.edu.gh`)).statusCode).toBe(202); // their own again is fine
    await env.sql`UPDATE memberships SET verified_via_email_id = NULL WHERE user_id = ${m.id}`;
    expect((await start("thief@st.ug.edu.gh")).statusCode).toBe(403);
    expect((await req("POST", ME, m.auth)).statusCode).toBe(403); // nowhere safe to send it

    // Asked for before they became a moderator, entered after.
    const u = await ugMember(env);
    const id = (await req("POST", "/v1/communities/ug/verifications", u.auth, { email: "second@st.ug.edu.gh" })).json().data.verificationId;
    await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${u.id}`;
    expect((await req("POST", `/v1/verifications/${id}/confirm`, u.auth, { code: codeFromMail(env, "second@st.ug.edu.gh") })).statusCode).toBe(403);
    expect((await req("GET", ME, u.auth)).json().data.sendTo).toBe(`${u.handle[0]}•••@st.ug.edu.gh`);

    // Members can still change theirs.
    const member = await signup(env);
    await verifyUg(env, member.auth, "old.address@st.ug.edu.gh");
    await verifyUg(env, member.auth, "new.address@st.ug.edu.gh");
  });
});
