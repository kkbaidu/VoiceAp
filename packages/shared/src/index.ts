/**
 * Shared contracts between the VoiceAp API and its clients (mobile, web).
 * Keep validation rules here so every app enforces the same limits.
 */
import { z } from "zod";

export const POST_MAX_LENGTH = 280;
export const OTP_LENGTH = 6;

export const handleSchema = z
  .string()
  .trim()
  .min(3, "Handles need at least 3 characters")
  .max(20, "Handles can be at most 20 characters")
  .regex(/^[A-Za-z0-9_]+$/, "Use only letters, numbers and underscores");

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")).pipe(z.string().max(254));

export const passwordSchema = z
  .string()
  .min(10, "Passwords need at least 10 characters")
  .max(200, "Passwords can be at most 200 characters");

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  handle: handleSchema,
  displayName: z.string().trim().min(1, "Enter your name").max(50, "Names can be at most 50 characters"),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });

export const startVerificationSchema = z.object({
  method: z.literal("email_domain").default("email_domain"),
  email: emailSchema,
});
export type StartVerificationInput = z.infer<typeof startVerificationSchema>;

export const confirmVerificationSchema = z.object({
  code: z.string().trim().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit code`),
});

export const createPostSchema = z.object({
  body: z.string().trim().min(1, "Write something first").max(POST_MAX_LENGTH, `Voices can be at most ${POST_MAX_LENGTH} characters`),
  replyToId: z.uuid().optional(),
});
export type CreatePostInput = z.infer<typeof createPostSchema>;

export const paginationSchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type Affiliation = "student" | "staff" | "alumni" | "guest";
export type MembershipStatus = "pending" | "active" | "expired" | "suspended" | "banned" | "left";
export type MembershipRole = "member" | "moderator" | "admin";

/** Error codes the API returns in `{ error: { code, message } }`. */
export type ApiErrorCode =
  | "validation_failed"
  | "unauthenticated"
  | "forbidden"
  | "membership_required"
  | "rules_not_accepted"
  | "not_found"
  | "handle_taken"
  | "email_taken"
  | "invalid_credentials"
  | "invalid_domain"
  | "email_already_verified"
  | "code_invalid"
  | "code_expired"
  | "too_many_attempts"
  | "rate_limited"
  | "internal_error";

const HASHTAG_RE = /(?:^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{1,50})/gu;

/** Hashtags as stored: without '#', lower-cased for grouping. */
export function extractHashtags(text: string): string[] {
  return extractHashtagsWithDisplay(text).map((h) => h.tag);
}

/** Hashtags with the spelling the author used first, e.g. { tag: "voltahall", display: "VoltaHall" }. */
export function extractHashtagsWithDisplay(text: string): { tag: string; display: string }[] {
  const seen = new Map<string, string>();
  for (const m of text.matchAll(HASHTAG_RE)) {
    const display = m[1]!;
    const tag = display.toLowerCase();
    if (!seen.has(tag)) seen.set(tag, display);
  }
  return [...seen].map(([tag, display]) => ({ tag, display }));
}

/**
 * Split text into plain and hashtag parts, so apps can make tags tappable.
 * e.g. "Hi #UG" -> [{ text: "Hi " }, { text: "#UG", tag: "ug" }]
 */
export function splitHashtags(text: string): { text: string; tag?: string }[] {
  const parts: { text: string; tag?: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(HASHTAG_RE)) {
    const start = m.index! + m[0].length - m[1]!.length - 1; // position of '#'
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: "#" + m[1]!, tag: m[1]!.toLowerCase() });
    last = start + m[1]!.length + 1;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
