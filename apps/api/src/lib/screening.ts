import { SCREEN_REASONS, type ScreenReason } from "@voiceap/shared";
import type { Queryable, Sql } from "../db/client.js";
import { openCase } from "./cases.js";
import { findPhrases } from "./phrases.js";

/**
 * Copies of the same longer text in a day, not counting each person's first. Many people posting the same words
 * once each is a campaign, not spam.
 */
const REPEATS = 2;
const REPEAT_MIN_LENGTH = 30;
const SEVERITY = Object.fromEntries(SCREEN_REASONS.map((r) => [r.id, r.severity])) as Record<ScreenReason, number>;

/**
 * Check a new voice and tell moderators if something needs a look. The voice stays up: words alone can't tell a
 * threat from a joke, and only people decide (ADR-0016). Returns whether to offer the author support.
 */
export async function screenVoice(tx: Queryable, v: { id: string; authorId: string; communityId: string; body: string; alts: string[]; now: Date }): Promise<{ support: boolean }> {
  const own = await tx<{ key: string; reason: ScreenReason }[]>`SELECT key, reason FROM screening_terms WHERE community_id = ${v.communityId}`;
  // Each text on its own, so words from two photos don't join into a phrase.
  const found = new Map<ScreenReason, string>();
  for (const text of [v.body, ...v.alts]) for (const f of findPhrases(text, own)) if (!found.has(f.reason)) found.set(f.reason, f.matched);

  if (!found.has("spam") && v.body.length >= REPEAT_MIN_LENGTH) {
    const [r] = await tx<{ n: number; repeats: number }[]>`
      SELECT count(*)::int AS n, (count(*) - count(DISTINCT author_id))::int AS repeats FROM posts
      WHERE community_id = ${v.communityId} AND created_at > ${new Date(v.now.getTime() - 86_400_000)} AND body = ${v.body}`;
    if (r!.repeats >= REPEATS) found.set("spam", `The same text ${r!.n} times in a day`);
  }
  if (!found.size) return { support: false };

  await addFlags(tx, { communityId: v.communityId, targetType: "post", targetId: v.id, targetUserId: v.authorId, now: v.now }, found);
  return { support: found.has("self_harm") };
}

/** Open (or join) the case about a voice or person with what an automatic check found, and say what it was. */
export async function addFlags(tx: Queryable, c: { communityId: string; targetType: "post" | "user"; targetId: string; targetUserId: string; now: Date }, found: Map<ScreenReason, string>) {
  const caseId = await openCase(tx, { ...c, severity: Math.max(...[...found.keys()].map((r) => SEVERITY[r])) });
  for (const [reason, matched] of found) {
    await tx`INSERT INTO screening_flags (case_id, reason, matched, created_at) VALUES (${caseId}, ${reason}, ${matched}, ${c.now})
             ON CONFLICT (case_id, reason) DO UPDATE SET matched = concat_ws(E'\\n', screening_flags.matched, EXCLUDED.matched)`;
  }
}

/** Voices (`p`) waiting for a moderator after a check aren't promoted: not in For You, and they don't make trends. */
export const notAwaitingReview = (sql: Sql) => sql`
  NOT EXISTS (SELECT 1 FROM moderation_cases wc JOIN screening_flags sf ON sf.case_id = wc.id
              WHERE wc.target_id = p.id AND wc.target_type = 'post' AND wc.status = 'open')`;
