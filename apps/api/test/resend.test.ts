import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { resendMailer } from "../src/lib/resend.js";
import { setupTestEnv, signup } from "./helpers.js";

const MAIL = { to: "ama@st.ug.edu.gh", subject: "123456 is your code", text: "Your code" };
const FROM = "VoiceAp <verify@mail.example>";

/** Answers each request with the next reply; an Error means no answer at all. */
function fake(...replies: (Error | [number, object?])[]) {
  const asked: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  const send = async (url: unknown, init?: RequestInit) => {
    asked.push({ url: String(url), headers: init!.headers as Record<string, string>, body: JSON.parse(init!.body as string) });
    const r = replies.shift()!;
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r[1] ?? { id: "x" }), { status: r[0] });
  };
  return { asked, mailer: resendMailer("re_secret", FROM, { fetch: send as typeof fetch, retryMs: 1 }) };
}

describe("sending email through Resend", () => {
  it("sends one plain email with the key", async () => {
    const { asked, mailer } = fake([200]);
    await mailer.send(MAIL);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ url: "https://api.resend.com/emails", headers: { authorization: "Bearer re_secret" }, body: { from: FROM, to: [MAIL.to], subject: MAIL.subject, text: MAIL.text } });
  });

  it("tries again when Resend is busy or unreachable, without sending twice", async () => {
    const { asked, mailer } = fake(new TypeError("fetch failed"), [429, { name: "rate_limit_exceeded", message: "Slow down" }], [200]);
    await mailer.send(MAIL);
    const keys = asked.map((a) => a.headers["idempotency-key"]);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    const next = fake([200]);
    await next.mailer.send(MAIL);
    expect(next.asked[0]!.headers["idempotency-key"]).not.toBe(keys[0]); // the same words to the same person is still a new email
  });

  it("gives up after three tries", async () => {
    const { asked, mailer } = fake([503], [503], [503], [200]);
    await expect(mailer.send(MAIL)).rejects.toThrow("503");
    expect(asked).toHaveLength(3);
  });

  it("doesn't retry what can't work, and says why without the key", async () => {
    for (const [status, name] of [[403, "validation_error"], [401, "validation_error"], [429, "daily_quota_exceeded"]] as const) {
      const { asked, mailer } = fake([status, { name, message: "The reason" }], [200]);
      const e = await mailer.send(MAIL).catch((x: Error) => x) as Error;
      expect(e.message).toBe(`Resend answered ${status} ${name}: The reason`);
      expect(JSON.stringify(e)).not.toContain("re_secret");
      expect(asked).toHaveLength(1);
    }
  });

  it("must be switched on, and needs a key", () => {
    const base = { DATABASE_URL: "x", JWT_SECRET: "j".repeat(32), OTP_SECRET: "o".repeat(32) };
    expect(loadConfig({ ...base, RESEND_API_KEY: "re_x" }).MAIL_PROVIDER).toBe("smtp"); // a key alone never emails real people
    expect(loadConfig({ ...base, MAIL_PROVIDER: "resend", RESEND_API_KEY: " re_x " }).RESEND_API_KEY).toBe("re_x");
    expect(() => loadConfig({ ...base, MAIL_PROVIDER: "resend", RESEND_API_KEY: "" })).toThrow("RESEND_API_KEY");
  });

  describe("when a code can't be sent", () => {
    const env = setupTestEnv();
    it("tells someone verifying their UG email, and doesn't count it towards the limit", async () => {
      const u = await signup(env);
      env.mailer.send = async () => { throw new Error("quota used up"); };
      for (let i = 0; i < 6; i++) {
        const r = await env.app.inject({ method: "POST", url: "/v1/communities/ug/verifications", headers: u.auth, payload: { email: `${u.handle}@st.ug.edu.gh` } });
        expect(r.statusCode).toBe(503);
        expect(r.json().error.message).toContain("couldn't send your code");
      }
      expect((await env.sql`SELECT 1 FROM verification_requests`).length).toBe(0);
    });
  });
});
