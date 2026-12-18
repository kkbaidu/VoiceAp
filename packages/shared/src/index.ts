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

const displayNameSchema = z.string().trim().min(1, "Enter your name").max(50, "Names can be at most 50 characters");

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  handle: handleSchema,
  displayName: displayNameSchema,
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
  /** Bring back an account you deleted less than ACCOUNT_GRACE_DAYS ago. */
  restore: z.boolean().optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

/** A deleted account can come back for this long; then it's erased. */
export const ACCOUNT_GRACE_DAYS = 30;
const codeSchema = z.string().trim().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit code`);

export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({ email: emailSchema, code: codeSchema, password: passwordSchema });
export const deleteAccountSchema = z.object({ password: z.string().min(1, "Enter your password").max(200) });
/** Downloading a copy of your data. */
export const exportDataSchema = deleteAccountSchema;
/** A deleted voice is erased for good after this long. */
export const DELETED_VOICE_DAYS = 30;

export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });

export const startVerificationSchema = z.object({
  method: z.literal("email_domain").default("email_domain"),
  email: emailSchema,
});
export type StartVerificationInput = z.infer<typeof startVerificationSchema>;

export const confirmVerificationSchema = z.object({
  code: codeSchema,
});

// ── Photos ──────────────────────────────────────────────────────────────────
export const MAX_POST_PHOTOS = 4;
export const ALT_MAX_LENGTH = 420;
/** Largest upload the API accepts. Apps shrink photos first, so this is rarely reached. */
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;
export const mediaPurposeSchema = z.enum(["post", "avatar", "banner"]);
export type MediaPurpose = z.infer<typeof mediaPurposeSchema>;

export const createPostSchema = z
  .object({
    /** May be empty when there are photos. */
    body: z.string().trim().max(POST_MAX_LENGTH, `Voices can be at most ${POST_MAX_LENGTH} characters`).default(""),
    media: z
      .array(z.object({
        id: z.uuid(),
        alt: z.string().trim().max(ALT_MAX_LENGTH, `Descriptions can be at most ${ALT_MAX_LENGTH} characters`).optional(),
      }))
      .max(MAX_POST_PHOTOS, `You can add up to ${MAX_POST_PHOTOS} photos`)
      .default([]),
    replyToId: z.uuid().optional(),
    /** Quote revoice: the voice shown inside this one. */
    quoteOfId: z.uuid().optional(),
    /** People outside the community can read it through a shared link. Members only unless the app says otherwise. */
    shareable: z.boolean().default(false),
  })
  .refine((v) => v.body.length > 0 || v.media.length > 0, { message: "Write something first", path: ["body"] })
  .refine((v) => new Set(v.media.map((m) => m.id)).size === v.media.length, { message: "Each photo can be added once", path: ["media"] })
  .refine((v) => !(v.replyToId && v.quoteOfId), { message: "A voice can be a reply or a quote, not both", path: ["quoteOfId"] });
export type CreatePostInput = z.infer<typeof createPostSchema>;

export const paginationSchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/** Shortest search worth running. */
export const SEARCH_MIN_LENGTH = 2;

export const searchSchema = z.object({
  q: z.string().trim().min(SEARCH_MIN_LENGTH, `Type at least ${SEARCH_MIN_LENGTH} characters`).max(80, "Searches can be at most 80 characters"),
  type: z.enum(["posts", "users", "hashtags"]).default("posts"),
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
  | "suspended"
  | "sharing_off"
  | "account_deleted"
  | "blocked"
  | "internal_error";

const LINK_RE = /\b(?:https?:\/\/|www\.)[^\s<>"\u201C\u201D]+/gi;

/** Links in a voice: what was typed, where it is, and the full address. Needs http(s):// or www. to count. */
function findLinks(text: string): { start: number; end: number; href: string }[] {
  const out: { start: number; end: number; href: string }[] = [];
  for (const m of text.matchAll(LINK_RE)) {
    let t = m[0];
    // "(see https://ug.edu.gh)." doesn't end in ")." but https://x.com/a_(b) keeps its bracket.
    for (;;) {
      const last = t.at(-1)!;
      const extra = /[.,!?;:'*\u2019\u2026\]}]/.test(last) || (last === ")" && t.split(")").length > t.split("(").length);
      if (!extra) break;
      t = t.slice(0, -1);
    }
    const href = /^www\./i.test(t) ? `https://${t}` : t;
    // A real host name with a dot, and no "user@" in front: https://ug.edu.gh@evil.com goes to evil.com.
    if (/^https?:\/\/[^/?#@\s]+\.[^/?#@\s.]{2,}(?:[/?#]|$)/i.test(href)) out.push({ start: m.index!, end: m.index! + t.length, href });
  }
  return out;
}

/** Full addresses of the links in a voice, in order. */
export const extractLinks = (text: string): string[] => findLinks(text).map((l) => l.href);

/** The text with links blanked out (same length), so "site.com/#news" isn't a hashtag and "x.com/@ama" isn't a mention. */
function withoutLinks(text: string): string {
  let out = text;
  for (const l of findLinks(text)) out = out.slice(0, l.start) + " ".repeat(l.end - l.start) + out.slice(l.end);
  return out;
}

const HASHTAG_RE = /(?:^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{1,50})/gu;

/** Hashtags as stored: without '#', lower-cased for grouping. */
export function extractHashtags(text: string): string[] {
  return extractHashtagsWithDisplay(text).map((h) => h.tag);
}

/** Hashtags with the spelling the author used first, e.g. { tag: "voltahall", display: "VoltaHall" }. */
export function extractHashtagsWithDisplay(text: string): { tag: string; display: string }[] {
  const seen = new Map<string, string>();
  for (const m of withoutLinks(text).matchAll(HASHTAG_RE)) {
    const display = m[1]!;
    const tag = display.toLowerCase();
    if (!seen.has(tag)) seen.set(tag, display);
  }
  return [...seen].map(([tag, display]) => ({ tag, display }));
}

/** People you can @mention in one voice; more are ignored (stops notification spam). */
export const MAX_MENTIONS = 10;
const MENTION_RE = /(?:^|[^A-Za-z0-9_@])@([A-Za-z0-9_]{3,20})(?![A-Za-z0-9_])/g;

/** @handles in a voice, lower-cased, without '@', first MAX_MENTIONS only. Emails like a@b.com don't count. */
export function extractMentions(text: string): string[] {
  const seen = new Set<string>();
  for (const m of withoutLinks(text).matchAll(MENTION_RE)) {
    seen.add(m[1]!.toLowerCase());
    if (seen.size === MAX_MENTIONS) break;
  }
  return [...seen];
}

/**
 * Split text into plain, hashtag, @mention and link parts, so apps can make them tappable.
 * e.g. "Hi @ama_k #UG" -> [{ text: "Hi " }, { text: "@ama_k", mention: "ama_k" }, { text: " " }, { text: "#UG", tag: "ug" }]
 */
export function splitEntities(text: string): { text: string; tag?: string; mention?: string; link?: string }[] {
  const hits: { start: number; end: number; tag?: string; mention?: string; link?: string }[] =
    findLinks(text).map(({ start, end, href }) => ({ start, end, link: href }));
  for (const m of withoutLinks(text).matchAll(HASHTAG_RE)) {
    const start = m.index! + m[0].length - m[1]!.length - 1;
    hits.push({ start, end: start + m[1]!.length + 1, tag: m[1]!.toLowerCase() });
  }
  for (const m of withoutLinks(text).matchAll(MENTION_RE)) {
    const start = m.index! + m[0].length - m[1]!.length - 1;
    hits.push({ start, end: start + m[1]!.length + 1, mention: m[1]!.toLowerCase() });
  }
  hits.sort((a, b) => a.start - b.start);
  const parts: { text: string; tag?: string; mention?: string; link?: string }[] = [];
  let last = 0;
  for (const h of hits) {
    if (h.start < last) continue;
    if (h.start > last) parts.push({ text: text.slice(last, h.start) });
    parts.push({ text: text.slice(h.start, h.end), ...(h.link ? { link: h.link } : h.tag ? { tag: h.tag } : { mention: h.mention }) });
    last = h.end;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/**
 * Split text into plain and hashtag parts, so apps can make tags tappable.
 * e.g. "Hi #UG" -> [{ text: "Hi " }, { text: "#UG", tag: "ug" }]
 */
export function splitHashtags(text: string): { text: string; tag?: string }[] {
  const parts: { text: string; tag?: string }[] = [];
  let last = 0;
  for (const m of withoutLinks(text).matchAll(HASHTAG_RE)) {
    const start = m.index! + m[0].length - m[1]!.length - 1; // position of '#'
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: "#" + m[1]!, tag: m[1]!.toLowerCase() });
    last = start + m[1]!.length + 1;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}


// ── Safety (docs/08) ────────────────────────────────────────────────────────

/**
 * Report reasons in the order people see them. Severity sets queue priority (docs/08 §2):
 * 5 hides the voice at once until a moderator reviews it; 3–4 are priority (target < 1 h); 1–2 standard (< 24 h).
 */
export const REPORT_REASONS = [
  { id: "harassment", label: "Harassment or bullying", hint: "Attacking, insulting or targeting someone", severity: 3 },
  { id: "hate", label: "Hate", hint: "Attacks on ethnicity, religion, gender, disability or origin", severity: 4 },
  { id: "threat", label: "Threat of violence", hint: "Threatening to hurt someone or a group", severity: 5 },
  { id: "self_harm", label: "Suicide or self-harm", hint: "Someone may be at risk", severity: 5 },
  { id: "child_safety", label: "Child sexual content", hint: "Sexual content involving anyone under 18", severity: 5 },
  { id: "sexual", label: "Sexual content", hint: "Nudity or sexual content", severity: 4 },
  { id: "privacy", label: "Private information", hint: "Phone numbers, addresses, private chats or photos shared without consent", severity: 4 },
  { id: "impersonation", label: "Pretending to be someone", hint: "A fake account of a person, office or organisation", severity: 2 },
  { id: "academic_fraud", label: "Exam leak or cheating", hint: "Leaked papers, cheating services or fake results", severity: 2 },
  { id: "misinformation", label: "False or misleading", hint: "Fake official notices or false claims", severity: 2 },
  { id: "spam", label: "Spam or scam", hint: "Ads, scams, repeated posts", severity: 1 },
  { id: "other", label: "Something else", hint: "Breaks a community rule in another way", severity: 1 },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["id"];
const reasonIds = REPORT_REASONS.map((r) => r.id) as [ReportReason, ...ReportReason[]];

/**
 * What the automatic check of new voices looks for. Severity only sets the place in the queue; nothing is hidden.
 * A threat ranks below a reported one, because words alone are often a joke.
 */
export const SCREEN_REASONS = [
  { id: "threat", severity: 4 }, { id: "hate", severity: 4 }, { id: "harassment", severity: 3 }, { id: "sexual", severity: 3 },
  { id: "child_safety", severity: 5 }, { id: "self_harm", severity: 5 }, { id: "academic_fraud", severity: 2 }, { id: "spam", severity: 1 }, { id: "other", severity: 1 },
] as const satisfies readonly { id: ReportReason; severity: number }[];
export type ScreenReason = (typeof SCREEN_REASONS)[number]["id"];

/** A word moderators want to be told about. */
export const screenTermSchema = z.object({
  phrase: z.string().trim().min(1, "Enter a word or phrase").max(50, "Keep it under 50 characters"),
  reason: z.enum(SCREEN_REASONS.map((r) => r.id) as [ScreenReason, ...ScreenReason[]], "Choose a reason"),
});

export const reportSchema = z.object({
  targetType: z.enum(["post", "user"]),
  targetId: z.uuid("Not a valid id"),
  reason: z.enum(reasonIds, "Choose a reason"),
  details: z.string().trim().max(500, "Keep details under 500 characters").optional(),
  community: z.string().default("ug"),
});

/** Muting lasts forever unless `days` is given. */
export const muteSchema = z.object({ days: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional() });

export const mutedWordSchema = z.object({
  phrase: z.string().trim().min(1, "Enter a word or phrase").max(50, "Keep it under 50 characters"),
  days: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional(),
});

export const MOD_ACTIONS = ["no_action", "remove", "warn", "suspend", "ban"] as const;
export type ModAction = (typeof MOD_ACTIONS)[number];
export const SUSPENSION_HOURS = [24, 72, 168] as const;

/**
 * A moderator's decision on a case. On a post case, warn/suspend/ban also remove the voice.
 * On an account case, "remove" takes down the photos in `removePhotos`, and the others may do so too.
 * Every action except no_action must say which rule was broken (docs/08 §1.2).
 */
export const modActionSchema = z
  .object({
    action: z.enum(MOD_ACTIONS),
    rule: z.number().int().min(1).optional(),
    userMessage: z.string().trim().max(500).optional(),
    note: z.string().trim().max(1000).optional(),
    suspensionHours: z.union([z.literal(24), z.literal(72), z.literal(168)]).optional(),
    /** Ids of the profile photo and/or banner to take down, as shown on the case. */
    removePhotos: z.array(z.uuid()).max(2).default([]),
  })
  .refine((a) => a.action !== "no_action" || a.removePhotos.length === 0, { message: "Clearing a case can't remove photos", path: ["removePhotos"] })
  .refine((a) => a.action === "no_action" || a.rule !== undefined, { message: "Choose the rule that was broken", path: ["rule"] })
  .refine((a) => a.action !== "suspend" || a.suspensionHours !== undefined, { message: "Choose how long", path: ["suspensionHours"] });


// ── Strike ladder (docs/08 §1.2) ────────────────────────────────────────────
export interface Ladder {
  /** Active strikes they already had when they posted the voice. */
  strikes: number;
  /** Active strikes given since, which don't count here: they hadn't been warned yet. */
  laterStrikes: number;
  /** Someone may be at risk, so no penalty is suggested. */
  helpFirst: boolean;
  /** Already banned, so there's no next step. */
  banned: boolean;
}
export type PenaltyStep = { action: "warn" | "ban"; hours?: undefined } | { action: "suspend"; hours: (typeof SUSPENSION_HOURS)[number] };
const LADDER: PenaltyStep[] = [{ action: "warn" }, { action: "suspend", hours: 24 }, { action: "suspend", hours: 72 }, { action: "suspend", hours: 168 }, { action: "ban" }];

/** The next step for someone who broke a rule, or null when none should be suggested. Moderators decide. */
export function suggestedStep(l: Ladder, banAtOnce: boolean): PenaltyStep | null {
  if (l.helpFirst || l.banned) return null;
  return banAtOnce ? LADDER.at(-1)! : LADDER[Math.min(l.strikes, LADDER.length - 1)]!;
}

/** Whether a decision differs from the suggestion, so the moderator must say why. Clearing a case never does. */
export function departsFromLadder(d: { action: ModAction; suspensionHours?: number }, step: PenaltyStep | null): boolean {
  if (!step || d.action === "no_action") return false;
  if (d.action === "remove") return step.action !== "warn"; // a first mistake can be removed without a strike
  return d.action !== step.action || d.suspensionHours !== step.hours;
}

/** Days after a decision during which the person can appeal it. */
export const APPEAL_WINDOW_DAYS = 30;

export const appealSchema = z.object({
  actionId: z.uuid("Not a valid id"),
  statement: z.string().trim().min(10, "Tell the moderators a bit more (at least 10 characters)").max(1000, "Keep it under 1,000 characters"),
});

export const appealDecisionSchema = z.object({
  decision: z.enum(["upheld", "overturned"], "Choose whether to keep or overturn the decision"),
  userMessage: z.string().trim().max(500).optional(),
  note: z.string().trim().max(1000).optional(),
});

// ── Profiles ────────────────────────────────────────────────────────────────
export const BIO_MAX_LENGTH = 160;

/** Empty strings clear optional fields. */
const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} can be at most ${max} characters`).transform((v) => (v === "" ? null : v)).nullable().optional();

export const updateProfileSchema = z.object({
  /** Off: nobody can share your voices by link, and links already sent stop working. */
  allowSharing: z.boolean().optional(),
  displayName: displayNameSchema.optional(),
  bio: z.string().trim().max(BIO_MAX_LENGTH, `Bios can be at most ${BIO_MAX_LENGTH} characters`).optional(),
  programme: optionalText(60, "Programme"),
  hall: optionalText(40, "Hall"),
  /** An uploaded photo's id, or null to go back to initials / the plain banner. */
  avatarMediaId: z.uuid().nullable().optional(),
  bannerMediaId: z.uuid().nullable().optional(),
  year: z.number().int().min(1, "Choose a year from 1 to 8").max(8, "Choose a year from 1 to 8").nullable().optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

// ── Push notifications ──────────────────────────────────────────────────────
export const registerDeviceSchema = z.object({
  pushToken: z.string().max(200).regex(/^Expo(nent)?PushToken\[[^\[\]\s]+\]$/, "Not a valid push token"),
  platform: z.enum(["ios", "android"]),
});

/** What to push. Moderator notices are always sent. `previews` puts the voice's text in the notification. */
export const notificationPrefsSchema = z.object({
  replies: z.boolean(),
  mentions: z.boolean(),
  quotes: z.boolean(),
  revoices: z.boolean(),
  likes: z.boolean(),
  follows: z.boolean(),
  previews: z.boolean(),
});
export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;
export const updateNotificationPrefsSchema = notificationPrefsSchema.partial()
  .refine((p) => Object.values(p).some((v) => v !== undefined), "Nothing to change");
