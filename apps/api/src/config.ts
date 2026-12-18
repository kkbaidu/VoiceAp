import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().default(3100),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  OTP_SECRET: z.string().min(32, "OTP_SECRET must be at least 32 characters"),
  /** "smtp" delivers to SMTP_URL, a local test mailbox in development. "resend" emails real people. */
  MAIL_PROVIDER: z.enum(["smtp", "resend"]).default("smtp"),
  RESEND_API_KEY: z.string().optional().transform((v) => v?.trim() || undefined),
  SMTP_URL: z.string().default("smtp://localhost:1125"),
  /** Folder for uploaded photos (development). */
  MEDIA_DIR: z.string().min(1).default("./var/media"),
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
}).refine((c) => c.MAIL_PROVIDER !== "resend" || c.RESEND_API_KEY, { path: ["RESEND_API_KEY"], message: "needed when MAIL_PROVIDER is resend" });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid configuration. Check apps/api/.env:\n${problems}`);
  }
  return parsed.data;
}
