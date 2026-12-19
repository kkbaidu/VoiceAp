import { afterAll, beforeAll, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createSql, type Sql } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { seed } from "../src/db/seed.js";
import { memoryMailer } from "../src/lib/mailer.js";
import type { WebFetcher, WebPage } from "../src/lib/web.js";
import { memoryStorage } from "../src/lib/storage.js";
import type { Config } from "../src/config.js";

const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://voiceap:voiceap@localhost:5544/voiceap_test";

export const config: Config = {
  DATABASE_URL: TEST_DB,
  PORT: 0,
  JWT_SECRET: "test-jwt-secret-that-is-at-least-32-characters",
  OTP_SECRET: "test-otp-secret-that-is-at-least-32-characters",
  MAIL_PROVIDER: "smtp",
  RESEND_API_KEY: undefined,
  SMTP_URL: "smtp://unused",
  MEDIA_DIR: "unused",
  STORAGE_PROVIDER: "disk",
  S3_ENDPOINT: undefined,
  S3_REGION: "auto",
  S3_BUCKET: undefined,
  S3_ACCESS_KEY_ID: undefined,
  S3_SECRET_ACCESS_KEY: undefined,
  PHOTO_SCAN: "off",
  OPENAI_API_KEY: undefined,
  PUSH_PROVIDER: "off",
  EXPO_ACCESS_TOKEN: undefined,
  PUBLIC_URL: "https://voiceap.example",
  TRUSTED_PROXIES: undefined,
  MAIL_FROM: "VoiceAp <verify@voiceap.app>",
};

export interface TestEnv {
  app: FastifyInstance;
  sql: Sql;
  mailer: ReturnType<typeof memoryMailer>;
  storage: ReturnType<typeof memoryStorage>;
  clock: { now: Date };
  /** Pages the fake web has, by address. Anything else doesn't exist. An Error means a temporary problem. */
  pages: Map<string, WebPage | Error>;
  web: WebFetcher & { asked: string[] };
}

/** Fresh app + clean database for each test. */
export function setupTestEnv(): TestEnv {
  const env = {} as TestEnv;
  beforeAll(async () => {
    env.sql = createSql(TEST_DB);
    await migrate(env.sql, () => {});
  });
  beforeEach(async () => {
    await env.sql`TRUNCATE users, communities, verification_requests, notifications, push_receipts, links, password_resets, password_attempts, data_exports, carried_sanctions, files_to_delete RESTART IDENTITY CASCADE`;
    await seed(env.sql);
    env.mailer = memoryMailer();
    env.storage = memoryStorage();
    env.clock = { now: new Date() };
    env.pages = new Map();
    const asked: string[] = [];
    env.web = {
      asked,
      async get(url) {
        asked.push(url);
        const p = env.pages.get(url);
        if (p instanceof Error) throw p;
        return p ?? null;
      },
    };
    env.app = buildApp({ web: env.web, config, sql: env.sql, mailer: env.mailer, storage: env.storage, now: () => env.clock.now });
    await env.app.ready();
  });
  afterAll(async () => {
    await env.app?.close();
    await env.sql?.end();
  });
  return env;
}

let n = 0;
export async function signup(env: TestEnv, handle = `user${++n}`) {
  const res = await env.app.inject({
    method: "POST", url: "/v1/auth/signup",
    payload: { email: `${handle}@gmail.com`, password: "correct horse battery", handle, displayName: handle },
  });
  if (res.statusCode !== 201) throw new Error(`signup failed: ${res.body}`);
  const body = res.json().data;
  return { id: body.user.id as string, handle, auth: { authorization: `Bearer ${body.accessToken}` }, refreshToken: body.refreshToken as string };
}

/** Run the whole email-domain flow and return the code that was "emailed". */
export async function verifyUg(env: TestEnv, auth: Record<string, string>, email: string, acceptRules = true) {
  const start = await env.app.inject({ method: "POST", url: "/v1/communities/ug/verifications", headers: auth, payload: { email } });
  if (start.statusCode !== 202) throw new Error(`start failed: ${start.body}`);
  const code = codeFromMail(env, email);
  const confirm = await env.app.inject({
    method: "POST", url: `/v1/verifications/${start.json().data.verificationId}/confirm`, headers: auth, payload: { code },
  });
  if (confirm.statusCode !== 200) throw new Error(`confirm failed: ${confirm.body}`);
  if (acceptRules) await env.app.inject({ method: "POST", url: "/v1/communities/ug/rules/accept", headers: auth });
  return confirm.json().data.membership;
}

export function codeFromMail(env: TestEnv, to: string): string {
  const mail = [...env.mailer.sent].reverse().find((m) => m.to === to.toLowerCase());
  const code = mail?.text.match(/\b(\d{6})\b/)?.[1];
  if (!code) throw new Error(`no code mailed to ${to}`);
  return code;
}

/** Give someone the moderator role, on a phone that has already been confirmed with a code. */
export async function makeModerator(env: TestEnv, userId: string) {
  await env.sql`UPDATE memberships SET role = 'moderator' WHERE user_id = ${userId}`;
  await env.sql`UPDATE sessions SET mod_confirmed_at = now() WHERE user_id = ${userId}`;
}

/** Signed-up, verified UG student who has accepted the rules. */
export async function ugMember(env: TestEnv, handle?: string) {
  const user = await signup(env, handle);
  await verifyUg(env, user.auth, `${user.handle}@st.ug.edu.gh`);
  return user;
}
