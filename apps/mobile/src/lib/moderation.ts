import { REPORT_REASONS, type Ladder, type ModAction, type PenaltyStep } from "@voiceap/shared";
import type { PostLink, PostMedia } from "./types";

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
  /** Found by the automatic check, with the words that matched (gone once the voice is erased). */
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
