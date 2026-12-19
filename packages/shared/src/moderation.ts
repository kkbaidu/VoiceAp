/**
 * Moderation words, types and rules shared by the API, the app and the web page for moderators. No zod or other
 * imports here: this is bundled into the web page, which allows no generated code.
 */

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
  { id: "graphic", label: "Violent or graphic", hint: "Blood, injuries, death or cruelty", severity: 3 },
  { id: "privacy", label: "Private information", hint: "Phone numbers, addresses, private chats or photos shared without consent", severity: 4 },
  { id: "impersonation", label: "Pretending to be someone", hint: "A fake account of a person, office or organisation", severity: 2 },
  { id: "academic_fraud", label: "Exam leak or cheating", hint: "Leaked papers, cheating services or fake results", severity: 2 },
  { id: "misinformation", label: "False or misleading", hint: "Fake official notices or false claims", severity: 2 },
  { id: "spam", label: "Spam or scam", hint: "Ads, scams, repeated posts", severity: 1 },
  { id: "other", label: "Something else", hint: "Breaks a community rule in another way", severity: 1 },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["id"];

/**
 * What the automatic checks of words and photos look for. Severity only sets the place in the queue; nothing is hidden.
 * A threat ranks below a reported one, because words alone are often a joke.
 */
export const SCREEN_REASONS = [
  { id: "threat", severity: 4 }, { id: "hate", severity: 4 }, { id: "harassment", severity: 3 }, { id: "sexual", severity: 3 },
  { id: "graphic", severity: 3 }, { id: "child_safety", severity: 5 }, { id: "self_harm", severity: 5 }, { id: "academic_fraud", severity: 2 }, { id: "spam", severity: 1 }, { id: "other", severity: 1 },
] as const satisfies readonly { id: ReportReason; severity: number }[];
export type ScreenReason = (typeof SCREEN_REASONS)[number]["id"];

export const MOD_ACTIONS = ["no_action", "remove", "warn", "suspend", "ban"] as const;
export type ModAction = (typeof MOD_ACTIONS)[number];
export const SUSPENSION_HOURS = [24, 72, 168] as const;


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

export interface PostMedia {
  id: string;
  /** Small version for feeds. Pass through assetUrl() before showing. */
  url: string;
  fullUrl: string;
  width: number;
  height: number;
  alt: string | null;
}

/** The page a voice links to. */
export interface PostLink {
  url: string;
  /** The site it really leads to, after redirects. */
  host: string;
  title: string;
  description: string | null;
  /** Our copy of the page's picture. Pass through assetUrl() before showing. */
  imageUrl: string | null;
}

export type PhotoKind = "avatar" | "banner";
export interface ProfilePhoto { id: string; purpose: PhotoKind; url: string }

/** "profile photo", "banner" or "profile photo and banner". */
export const photoNames = (kinds: PhotoKind[]) => kinds.map((k) => (k === "avatar" ? "profile photo" : "banner")).join(" and ");

export interface CaseTarget {
  type: "post" | "user";
  user: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  /** Account cases: the photos on their profile now. */
  photos: ProfilePhoto[];
  post: { id: string; body: string; media: PostMedia[]; link: PostLink | null; createdAt: string; state: "visible" | "limited" | "hidden" | "removed" | "deleted" } | null;
}

export interface CaseSummary {
  id: string;
  status: "open" | "resolved";
  severity: number;
  reportCount: number;
  autoHidden: boolean;
  /** Urgent, and not decided within an hour. */
  overdue: boolean;
  /** Other moderators who have it open now. */
  looking: { handle: string; displayName: string }[];
  openedAt: string;
  resolvedAt: string | null;
  target: CaseTarget;
  reasons: { reason: string; count: number }[] | null;
  /** Found by the automatic check, with the words that matched or what a photo may show (gone once the voice is erased). */
  flags: { reason: string; matched: string | null }[];
}

export interface CaseDetail extends CaseSummary {
  reports: { reason: string; details: string | null; createdAt: string }[];
  actions: { action: ModAction; rule: number | null; note: string | null; userMessage: string | null; createdAt: string; removedPhotos: PhotoKind[]; removedMedia: ProfilePhoto[];
             suggested: { action: PenaltyStep["action"]; hours: number | null } | null }[];
  history: {
    voices: number; memberSince: string | null; status: string | null; activeStrikes: number; suspendedUntil: string | null;
    pastDecisions: { action: ModAction; rule: number | null; createdAt: string; removedPhotos: PhotoKind[]; overturned: boolean }[];
  };
  rules: { position: number; title: string; banAtOnce: boolean }[];
  ladder: Ladder;
}

export const reasonLabel = (id: string) => REPORT_REASONS.find((r) => r.id === id)?.label ?? id;

export const CHECK_NOTE = "Automatic checks compare words and scan photos. They can't tell a joke, a quote, news or art from the real thing, so look for yourself first.";

/** "2 reports: Hate, Spam or scam · Found automatically: Threat of violence" */
export function caseSources(c: Pick<CaseSummary, "reportCount" | "reasons" | "flags">): string {
  const list = (xs: { reason: string }[]) => xs.map((x) => reasonLabel(x.reason)).join(", ");
  return [
    c.reportCount ? `${reportsLabel(c.reportCount)}: ${list(c.reasons ?? [])}` : null,
    c.flags.length ? `Found automatically: ${list(c.flags)}` : null,
  ].filter(Boolean).join(" · ");
}
/** "Kofi Mensah is looking at this", or null. */
export function lookingLabel(looking: CaseSummary["looking"]): string | null {
  if (!looking.length) return null;
  const [first, ...rest] = looking;
  return rest.length ? `${first!.displayName} and ${rest.length} more are looking at this` : `${first!.displayName} is looking at this`;
}
export const reportsLabel = (n: number) => `${n} ${n === 1 ? "report" : "reports"}`;

export const ACTION_LABEL: Record<ModAction, string> = {
  no_action: "Cleared (no action)",
  remove: "Voice removed",
  warn: "Warning",
  suspend: "Suspended",
  ban: "Banned",
};

/** "Warning · profile photo removed", for decisions about voices and accounts. */
export function actionLabel(a: { action: ModAction; removedPhotos: PhotoKind[] }): string {
  if (!a.removedPhotos.length) return ACTION_LABEL[a.action];
  const photos = `${photoNames(a.removedPhotos)} removed`;
  return a.action === "remove" ? photos[0]!.toUpperCase() + photos.slice(1) : `${ACTION_LABEL[a.action]} · ${photos}`;
}

export const HOURS_LABEL: Record<number, string> = { 24: "24 hours", 72: "3 days", 168: "7 days" };

/** "Warn", "Suspend for 3 days" or "Ban from UG". */
export const stepLabel = (s: { action: PenaltyStep["action"]; hours?: number | null }) =>
  s.action === "warn" ? "Warn" : s.action === "ban" ? "Ban from UG" : `Suspend for ${HOURS_LABEL[s.hours!]}`;

/** Why the ladder suggests a step. */
export function stepReason(l: Ladder, rule: { position: number } | undefined): string {
  if (rule) return `Breaking rule ${rule.position} means a ban at once.`;
  const had = l.strikes === 0 ? "They had no active strikes when they posted this."
    : `They already had ${l.strikes} active ${l.strikes === 1 ? "strike" : "strikes"} when they posted this.`;
  return l.laterStrikes ? `${had} ${l.laterStrikes} given since ${l.laterStrikes === 1 ? "doesn't" : "don't"} count, because they hadn't been warned yet.` : had;
}

// ── Deciding a case ─────────────────────────────────────────────────────────
export const CHOICE_LABEL: Record<ModAction, string> = {
  no_action: "Clear: no rule broken",
  remove: "Remove the voice",
  warn: "Warn (strike)",
  suspend: "Suspend posting",
  ban: "Ban from UG",
};
export const choiceLabel = (c: CaseDetail, a: ModAction) => (a === "remove" && c.target.type !== "post" ? "Remove photos only" : CHOICE_LABEL[a]);
export const choicesFor = (c: CaseDetail) => MOD_ACTIONS.filter((a) => c.target.type === "post" || a !== "remove" || c.target.photos.length > 0);

/** What a moderator has filled in so far. */
export interface DecisionDraft { action: ModAction | null; rule?: number; hours?: (typeof SUSPENSION_HOURS)[number]; removePhotos: string[]; userMessage: string; note: string }

/** The suggested step for this draft, and whether the draft departs from it. */
export function suggestionFor(c: CaseDetail, d: DecisionDraft) {
  const banRule = c.rules.find((r) => r.position === d.rule && r.banAtOnce);
  const step = suggestedStep(c.ladder, !!banRule);
  return { banRule, step, departs: d.action !== null && departsFromLadder({ action: d.action, suspensionHours: d.hours }, step) };
}
const photosToRemove = (c: CaseDetail, d: DecisionDraft) =>
  d.action && d.action !== "no_action" ? c.target.photos.filter((p) => d.removePhotos.includes(p.id)) : [];

/** The first thing missing from a decision, or null when it can be sent. */
export function decisionProblem(c: CaseDetail, d: DecisionDraft): string | null {
  if (!d.action) return "Choose a decision";
  if (c.target.type !== "post" && d.action === "remove" && !photosToRemove(c, d).length) return "Choose which photo to remove";
  if (d.action !== "no_action" && d.rule === undefined) return "Choose the rule that was broken";
  if (d.action === "suspend" && !d.hours) return "Choose how long";
  if (suggestionFor(c, d).departs && !d.note.trim()) return "Say why you're not using the suggested step";
  return null;
}

/** A finished draft as the API takes it. */
export const decisionInput = (c: CaseDetail, d: DecisionDraft) => ({
  action: d.action!, rule: d.action === "no_action" ? undefined : d.rule, suspensionHours: d.action === "suspend" ? d.hours : undefined,
  userMessage: (d.action !== "no_action" && d.userMessage.trim()) || undefined, note: d.note.trim() || undefined, removePhotos: photosToRemove(c, d).map((p) => p.id),
});

/** "You're about to …", shown before a decision is saved. */
export function confirmDecision(c: CaseDetail, d: DecisionDraft): string {
  const isPost = c.target.type === "post";
  const photos = photoNames(photosToRemove(c, d).map((p) => p.purpose));
  const length = d.action === "suspend" ? ` for ${HOURS_LABEL[d.hours!]}` : "";
  const what = d.action === "no_action" ? (c.autoHidden ? "clear this case and show the voice again" : "clear this case")
    : !isPost && d.action === "remove" ? `remove their ${photos}`
    : `${{ remove: "remove the voice", warn: "give them a warning (a strike)", suspend: "suspend them from posting", ban: "ban them from UG" }[d.action!]}${length}${isPost && d.action !== "remove" ? " and remove the voice" : ""}${photos ? ` and remove their ${photos}` : ""}`;
  return `You're about to ${what}. @${c.target.user.handle} will ${d.action === "no_action" ? "not be told" : "get a notice with the rule"}.`;
}

/** "Hidden until reviewed", "Visible to members" or "Voice removed". */
export const postStateLabel = (state: string) =>
  state === "hidden" ? "Hidden until reviewed" : state === "visible" ? "Visible to members" : `Voice ${state}`;

/** Priority as docs/08 describes it. */
export function priority(severity: number): { label: string; urgent: boolean } {
  if (severity >= 5) return { label: "Urgent", urgent: true };
  if (severity >= 3) return { label: "Priority", urgent: false };
  return { label: "Standard", urgent: false };
}

// ── Notices and appeals ─────────────────────────────────────────────────────

/** A decision as its author sees it in Notifications. */
export interface Decision {
  actionId: string;
  action: Exclude<ModAction, "no_action">;
  message: string | null;
  /** Whether the report was about one voice or the account. */
  about: "post" | "user";
  removedPhotos: PhotoKind[];
  rule: { position: number; title: string } | null;
  endsAt: string | null;
  appealUntil: string;
  canAppeal: boolean;
  appeal: { id: string; status: "open" | "upheld" | "overturned"; message: string | null; decidedAt: string | null } | null;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** What a moderation notice says: what happened, and which rule (docs/08 §1.2). */
export function decisionText(m: Decision): string {
  const rule = m.rule ? ` for breaking rule ${m.rule.position}, "${m.rule.title}"` : "";
  const n = m.removedPhotos.length;
  const removed = m.about === "post" ? " Your voice was removed." : n ? ` Your ${photoNames(m.removedPhotos)} ${n > 1 ? "were" : "was"} removed.` : "";
  switch (m.action) {
    case "remove": return `A UG moderator removed your ${n ? photoNames(m.removedPhotos) : "voice"}${rule}.`;
    case "warn": return `You got a warning${rule}.${removed} Repeated breaks can lead to a suspension.`;
    case "suspend": return `You were suspended from posting, replying and liking${m.endsAt ? ` until ${when(m.endsAt)}` : ""}${rule}.${removed}`;
    case "ban": return `You were banned from VoiceAp UG${rule}.${removed}`;
  }
}

/** What an appeal result notice says. */
export function appealResultText(m: Decision): string {
  if (m.appeal?.status !== "overturned") return "A different UG moderator reviewed your appeal and kept the decision.";
  const undone: Record<Decision["action"], string> = {
    remove: "",
    warn: "The warning no longer counts against you.",
    suspend: "Your suspension is lifted.",
    ban: "Your ban is lifted. Welcome back.",
  };
  const n = m.removedPhotos.length;
  const back = m.about === "post" ? "Your voice is back."
    : n ? `Your ${photoNames(m.removedPhotos)} ${n > 1 ? "are" : "is"} back, unless you've added a new one since.` : "";
  return ["Your appeal was accepted and the decision was overturned.", undone[m.action], back].filter(Boolean).join(" ");
}

export const dayMonth = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** An appeal as moderators see it. */
export interface AppealSummary {
  id: string;
  status: "open" | "upheld" | "overturned";
  statement: string;
  createdAt: string;
  decidedAt: string | null;
  userMessage: string | null;
  note: string | null;
  appellant: { id: string; handle: string; displayName: string };
  decision: { id: string; action: ModAction; note: string | null; userMessage: string | null; createdAt: string; rule: { position: number; title: string } | null; removedPhotos: PhotoKind[]; removedMedia: ProfilePhoto[]; byYou: boolean };
  target: { caseId: string; type: "post" | "user"; post: { id: string; body: string; media: PostMedia[]; link: PostLink | null; state: string } | null };
  canDecide: boolean;
}

const UNDO: Partial<Record<ModAction, string>> = {
  warn: "The strike is cancelled.",
  suspend: "The suspension ends now.",
  ban: "Their membership is restored.",
};
/** What overturning does, in the order it matters. */
export function undoText(a: AppealSummary): string {
  const { action, removedPhotos } = a.decision;
  const shown = a.target.type === "post" ? "The voice is shown again."
    : removedPhotos.length ? `Their ${photoNames(removedPhotos)} will be put back, unless they've added a new one.` : "";
  return [UNDO[action], shown].filter(Boolean).join(" ");
}
/** "You're about to …", shown before an appeal is decided. */
export const confirmAppeal = (a: AppealSummary, decision: "upheld" | "overturned") =>
  `You're about to ${decision === "overturned" ? `overturn this decision. ${undoText(a)}` : "keep this decision."} @${a.appellant.handle} will be told the result.`;

/** "5s", "12m", "3h" or "4 Dec". */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
/** "3h ago", or the date on its own once it's older than a day. */
export const agoText = (iso: string) => (Date.now() - new Date(iso).getTime() < 86_400_000 ? `${timeAgo(iso)} ago` : timeAgo(iso));
