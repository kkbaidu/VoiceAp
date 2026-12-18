import { REPORT_REASONS, type ModAction } from "@voiceap/shared";

export interface CaseTarget {
  type: "post" | "user";
  user: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  post: { id: string; body: string; createdAt: string; state: "visible" | "limited" | "hidden" | "removed" | "deleted" } | null;
}

export interface CaseSummary {
  id: string;
  status: "open" | "resolved";
  severity: number;
  reportCount: number;
  autoHidden: boolean;
  openedAt: string;
  resolvedAt: string | null;
  target: CaseTarget;
  reasons: { reason: string; count: number }[] | null;
}

export interface CaseDetail extends CaseSummary {
  reports: { reason: string; details: string | null; createdAt: string }[];
  actions: { action: ModAction; rule: number | null; note: string | null; userMessage: string | null; createdAt: string }[];
  history: {
    voices: number; memberSince: string | null; status: string | null; activeStrikes: number; suspendedUntil: string | null;
    pastDecisions: { action: ModAction; rule: number | null; createdAt: string }[];
  };
  rules: { position: number; title: string }[];
}

export const reasonLabel = (id: string) => REPORT_REASONS.find((r) => r.id === id)?.label ?? id;

export const ACTION_LABEL: Record<ModAction, string> = {
  no_action: "Cleared (no action)",
  remove: "Voice removed",
  warn: "Warning",
  suspend: "Suspended",
  ban: "Banned",
};

/** Priority as docs/08 describes it. */
export function priority(severity: number): { label: string; urgent: boolean } {
  if (severity >= 5) return { label: "Urgent", urgent: true };
  if (severity >= 3) return { label: "Priority", urgent: false };
  return { label: "Standard", urgent: false };
}
