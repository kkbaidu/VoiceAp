import { z } from "zod";
import type { S3Options } from "./lib/s3.js";

/** Blank in .env means not set. */
const optional = z.string().optional().transform((v) => v?.trim() || undefined);

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(3100),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  OTP_SECRET: z.string().min(32, "OTP_SECRET must be at least 32 characters"),
  /** "smtp" delivers to SMTP_URL, a local test mailbox in development. "resend" emails real people. */
  MAIL_PROVIDER: z.enum(["smtp", "resend"]).default("smtp"),
  RESEND_API_KEY: z.string().optional().transform((v) => v?.trim() || undefined),
  SMTP_URL: z.string().default("smtp://localhost:1125"),
  /** "disk" keeps photos in MEDIA_DIR, which many hosts wipe on every update. "s3" is for R2, S3 and the like. */
  STORAGE_PROVIDER: z.enum(["disk", "s3"]).default("disk"),
  /** The service's address without the bucket, e.g. https://<account id>.r2.cloudflarestorage.com */
  S3_ENDPOINT: optional.refine((u) => !u || /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(u), "must start with https://").transform((u) => u?.replace(/\/+$/, "")),
  /** "auto" for R2; the bucket's region for Amazon S3. */
  S3_REGION: optional.transform((v) => v ?? "auto"),
  S3_BUCKET: optional.refine((b) => !b || /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(b), "isn't a bucket name"),
  S3_ACCESS_KEY_ID: optional,
  S3_SECRET_ACCESS_KEY: optional,
  /** Folder for uploaded photos (development). */
  MEDIA_DIR: z.string().min(1).default("./var/media"),
  /** "openai" has new photos checked for nudity and violence by OpenAI. "off" sends photos nowhere. */
  PHOTO_SCAN: z.enum(["off", "openai"]).default("off"),
  OPENAI_API_KEY: optional,
  /** "expo" sends push notifications through Expo's service. "off" keeps everything on this server. */
  PUSH_PROVIDER: z.enum(["off", "expo"]).default("off"),
  /** Only needed if "enhanced push security" is on in the Expo account. */
  EXPO_ACCESS_TOKEN: z.string().optional().transform((v) => v || undefined),
  /** Where people outside reach this server, for links to shared voices. No slash at the end. */
  PUBLIC_URL: z.url({ protocol: /^https?$/ }).default("http://localhost:3100").transform((u) => new URL(u).origin),
  /**
   * Addresses of our own proxies (load balancer, Cloudflare…), comma-separated: IPs, ranges like 10.0.0.0/8, or
   * "loopback" and "uniquelocal". Only their notes about where a request came from are believed. Left out, everyone
   * seems to come from the proxy and shares one sign-in limit; too wide, and callers can claim any address.
   */
  TRUSTED_PROXIES: z.string().optional().transform((v) => v?.trim() || undefined),
  /** With Resend, the domain must be verified there. */
  MAIL_FROM: z.string().default("VoiceAp <verify@voiceap.app>"),
}).refine((c) => c.MAIL_PROVIDER !== "resend" || c.RESEND_API_KEY, { path: ["RESEND_API_KEY"], message: "needed when MAIL_PROVIDER is resend" })
  .refine((c) => c.STORAGE_PROVIDER !== "s3" || s3Options(c), { path: ["STORAGE_PROVIDER"], message: "s3 needs S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY" })
  .refine((c) => c.PHOTO_SCAN !== "openai" || c.OPENAI_API_KEY, { path: ["OPENAI_API_KEY"], message: "needed when PHOTO_SCAN is openai" });

export type Config = z.infer<typeof schema>;

/** How to reach the photo bucket, or null until all of it is filled in. */
export function s3Options(c: { S3_ENDPOINT?: string; S3_REGION: string; S3_BUCKET?: string; S3_ACCESS_KEY_ID?: string; S3_SECRET_ACCESS_KEY?: string }): S3Options | null {
  if (!c.S3_ENDPOINT || !c.S3_BUCKET || !c.S3_ACCESS_KEY_ID || !c.S3_SECRET_ACCESS_KEY) return null;
  return { endpoint: c.S3_ENDPOINT, region: c.S3_REGION, bucket: c.S3_BUCKET, accessKeyId: c.S3_ACCESS_KEY_ID, secretAccessKey: c.S3_SECRET_ACCESS_KEY };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid configuration. Check apps/api/.env:\n${problems}`);
  }
  return parsed.data;
}
