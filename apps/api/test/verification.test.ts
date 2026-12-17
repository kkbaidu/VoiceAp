import { describe, expect, it } from "vitest";
import { codeFromMail, setupTestEnv, signup, verifyUg } from "./helpers.js";

describe("joining VoiceAp UG with a UG email", () => {
  const env = setupTestEnv();
  const start = (auth: Record<string, string>, email: string) =>
    env.app.inject({ method: "POST", url: "/v1/communities/ug/verifications", headers: auth, payload: { email } });
  const confirm = (auth: Record<string, string>, id: string, code: string) =>
    env.app.inject({ method: "POST", url: `/v1/verifications/${id}/confirm`, headers: auth, payload: { code } });

  it("makes a student an active member after the emailed code", async () => {
    const user = await signup(env);
    const membership = await verifyUg(env, user.auth, "Ama.Kumi@ST.UG.EDU.GH", false);
    expect(membership).toMatchObject({ affiliation: "student", status: "active", rulesAccepted: false });
    const list = await env.app.inject({ method: "GET", url: "/v1/me/memberships", headers: user.auth });
    expect(list.json().data).toEqual([expect.objectContaining({ slug: "ug", affiliation: "student" })]);
  });

  it("gives staff emails the staff badge", async () => {
    const user = await signup(env);
    expect(await verifyUg(env, user.auth, "lecturer@ug.edu.gh")).toMatchObject({ affiliation: "staff" });
  });

  it("rejects other domains, including look-alikes", async () => {
    const user = await signup(env);
    for (const email of ["me@gmail.com", "me@st.ug.edu.gh.evil.com", "me@fake-ug.edu.gh"]) {
      const res = await start(user.auth, email);
      expect(res.statusCode, email).toBe(422);
      expect(res.json().error.code).toBe("invalid_domain");
    }
    expect(env.mailer.sent).toHaveLength(0);
  });

  it("never stores the code in plain text", async () => {
    const user = await signup(env);
    await start(user.auth, "kofi@st.ug.edu.gh");
    const code = codeFromMail(env, "kofi@st.ug.edu.gh");
    const [row] = await env.sql<{ code_hash: string }[]>`SELECT code_hash FROM verification_requests`;
    expect(row!.code_hash).not.toContain(code);
    expect(row!.code_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("locks the code after 5 wrong attempts", async () => {
    const user = await signup(env);
    const id = (await start(user.auth, "esi@st.ug.edu.gh")).json().data.verificationId;
    const real = codeFromMail(env, "esi@st.ug.edu.gh");
    const wrong = real === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await confirm(user.auth, id, wrong)).json().error.code).toBe("code_invalid");
    const res = await confirm(user.auth, id, real);
    expect(res.statusCode).toBe(429);
    expect(res.json().error.code).toBe("too_many_attempts");
  });

  it("expires codes after 10 minutes", async () => {
    const user = await signup(env);
    const id = (await start(user.auth, "yaw@st.ug.edu.gh")).json().data.verificationId;
    env.clock.now = new Date(env.clock.now.getTime() + 11 * 60_000);
    const res = await confirm(user.auth, id, codeFromMail(env, "yaw@st.ug.edu.gh"));
    expect(res.statusCode).toBe(410);
  });

  it("won't let someone else confirm your code", async () => {
    const owner = await signup(env);
    const other = await signup(env);
    const id = (await start(owner.auth, "abena@st.ug.edu.gh")).json().data.verificationId;
    const res = await confirm(other.auth, id, codeFromMail(env, "abena@st.ug.edu.gh"));
    expect(res.statusCode).toBe(404);
  });

  it("allows one UG email per VoiceAp account", async () => {
    const first = await signup(env);
    await verifyUg(env, first.auth, "nana@st.ug.edu.gh");
    const second = await signup(env);
    const res = await start(second.auth, "nana@st.ug.edu.gh");
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("email_already_verified");
  });

  it("stops a second account that started before the first one finished", async () => {
    const a = await signup(env);
    const b = await signup(env);
    const idB = (await start(b.auth, "race@st.ug.edu.gh")).json().data.verificationId;
    const codeB = codeFromMail(env, "race@st.ug.edu.gh");
    await verifyUg(env, a.auth, "race@st.ug.edu.gh");
    const res = await confirm(b.auth, idB, codeB);
    expect(res.statusCode).toBe(409);
  });

  it("limits how many codes one email can receive", async () => {
    const user = await signup(env);
    for (let i = 0; i < 3; i++) expect((await start(user.auth, "spam@st.ug.edu.gh")).statusCode).toBe(202);
    const res = await start(user.auth, "spam@st.ug.edu.gh");
    expect(res.statusCode).toBe(429);
    expect(env.mailer.sent).toHaveLength(3);
  });

  it("treats an expired membership as not a member", async () => {
    const user = await signup(env);
    await verifyUg(env, user.auth, "old@st.ug.edu.gh");
    env.clock.now = new Date(env.clock.now.getTime() + 366 * 86_400_000);
    const res = await env.app.inject({ method: "GET", url: "/v1/communities/ug/timeline/latest", headers: user.auth });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("membership_required");
  });
});
