import type postgres from "postgres";
import type { Queryable, Sql } from "../db/client.js";
import { ApiError } from "./errors.js";

/** A user id, or a column holding one. */
type UserRef = string | postgres.PendingQuery<postgres.Row[]>;

/**
 * SQL filters for posts (`p`) a viewer should not see.
 * Blocks work both ways and everywhere; mutes and muted words only quiet feeds (docs/08 §2.3).
 */
export const notBlocked = (sql: Sql, viewer: UserRef, author = sql`p.author_id`) => sql`
  NOT EXISTS (SELECT 1 FROM blocks b
              WHERE (b.blocker_id = ${viewer} AND b.blocked_id = ${author})
                 OR (b.blocker_id = ${author} AND b.blocked_id = ${viewer}))`;

export const notMutedAuthor = (sql: Sql, viewer: UserRef, now: Date, author = sql`p.author_id`) => sql`
  NOT EXISTS (SELECT 1 FROM mutes mu
              WHERE mu.muter_id = ${viewer} AND mu.muted_id = ${author}
                AND (mu.expires_at IS NULL OR mu.expires_at > ${now}))`;

/**
 * Muted words match whole words or phrases, ignoring case: muting "water" hides "Water is back"
 * but not "waterproof"; "#VoltaHall" matches the hashtag. Regex characters in a phrase are escaped.
 */
export const noMutedWords = (sql: Sql, viewer: string, now: Date, body = sql`p.body`) => sql`
  NOT EXISTS (SELECT 1 FROM muted_words mw
              WHERE mw.user_id = ${viewer} AND (mw.expires_at IS NULL OR mw.expires_at > ${now})
                AND ${body} ~* ('(^|[^[:alnum:]_])'
                                || regexp_replace(mw.phrase::text, '([.^$*+?()\\[\\]{}|\\\\-])', '\\\\\\1', 'g')
                                || '($|[^[:alnum:]_])'))`;

/** Everything a feed hides: blocks, muted people and muted words. */
export const feedFilters = (sql: Sql, viewer: string, now: Date) =>
  sql`${notBlocked(sql, viewer)} AND ${notMutedAuthor(sql, viewer, now)} AND ${noMutedWords(sql, viewer, now)}`;

/**
 * Whether a notification (`n`) should reach its recipient: nothing from people they blocked/muted (or who
 * blocked them) or whose account is closed, and nothing about voices that are gone or in communities they've left.
 * Moderation notices have no actor and always show, even about removed voices. Alerts about cases are for
 * people who are still moderators.
 */
export const notificationShown = (sql: Sql, recipient: UserRef, now: Date) => sql`
  (n.actor_id IS NULL OR (${notBlocked(sql, recipient, sql`n.actor_id`)} AND ${notMutedAuthor(sql, recipient, now, sql`n.actor_id`)}
                          AND EXISTS (SELECT 1 FROM users au WHERE au.id = n.actor_id AND au.status = 'active')))
  AND (n.type <> 'case' OR EXISTS (
        SELECT 1 FROM memberships mm WHERE mm.user_id = ${recipient} AND mm.community_id = n.community_id AND mm.role IN ('moderator','admin')
          AND mm.status = 'active' AND (mm.expires_at IS NULL OR mm.expires_at > ${now})))
  AND (n.type IN ('moderation','appeal') OR n.post_id IS NULL OR EXISTS (
        SELECT 1 FROM posts sp JOIN memberships m ON m.community_id = sp.community_id
        WHERE sp.id = n.post_id AND sp.deleted_at IS NULL AND sp.moderation_state = 'visible'
          AND m.user_id = ${recipient} AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > ${now})))`;

export async function isBlockedEitherWay(sql: Queryable, a: string, b: string): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM blocks WHERE (blocker_id = ${a} AND blocked_id = ${b}) OR (blocker_id = ${b} AND blocked_id = ${a}) LIMIT 1`;
  return rows.length > 0;
}

// ── Limits (docs/08 §2.2) ───────────────────────────────────────────────────
export const LIMITS = {
  /** Members verified less than a week ago. */
  newMemberPostsPerDay: 20,
  newMemberDays: 7,
  postsPerDay: 300,
  followsPerHour: 50,
  reportsPerHour: 20,
  uploadsPerHour: 60,
} as const;

const HOUR = 3_600_000;

function limited(message: string): ApiError {
  return new ApiError(429, "rate_limited", message);
}

const formatUntil = (d: Date) =>
  d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });

/**
 * Check someone may post, reply or like in a community right now:
 * not suspended, and under the posting limit (`posting` = creating a voice).
 */
export async function requireCanAct(sql: Sql, userId: string, communityId: string, now: Date, opts: { posting?: boolean } = {}) {
  const [s] = await sql<{ ends_at: Date | null }[]>`
    SELECT ends_at FROM sanctions
    WHERE user_id = ${userId} AND (community_id = ${communityId} OR community_id IS NULL)
      AND kind = 'suspension' AND revoked_at IS NULL AND starts_at <= ${now} AND (ends_at IS NULL OR ends_at > ${now})
    ORDER BY ends_at DESC NULLS FIRST LIMIT 1`;
  if (s) {
    throw new ApiError(403, "suspended", s.ends_at
      ? `You can't post, reply or like until ${formatUntil(s.ends_at)} because a moderator suspended you. Check your notifications for the reason.`
      : "You can't post, reply or like because a moderator suspended you. Check your notifications for the reason.");
  }
  if (!opts.posting) return;

  const [r] = await sql<{ posts: number; new_member: boolean }[]>`
    SELECT (SELECT count(*)::int FROM posts WHERE author_id = ${userId} AND community_id = ${communityId}
              AND created_at > ${new Date(now.getTime() - 24 * HOUR)}) AS posts,
           (SELECT verified_at > ${new Date(now.getTime() - LIMITS.newMemberDays * 24 * HOUR)}
              FROM memberships WHERE user_id = ${userId} AND community_id = ${communityId}) AS new_member`;
  const max = r!.new_member ? LIMITS.newMemberPostsPerDay : LIMITS.postsPerDay;
  if (r!.posts >= max) {
    throw limited(r!.new_member
      ? `New members can post ${max} voices a day during their first week. Try again later.`
      : `You've reached ${max} voices in a day. Try again later.`);
  }
}

export async function requireUnderFollowLimit(sql: Sql, userId: string, now: Date) {
  const [r] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM follows WHERE follower_id = ${userId} AND created_at > ${new Date(now.getTime() - HOUR)}`;
  if (r!.n >= LIMITS.followsPerHour) throw limited(`You can follow up to ${LIMITS.followsPerHour} people an hour. Try again later.`);
}

export async function requireUnderReportLimit(sql: Sql, userId: string, now: Date) {
  const [r] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM reports WHERE reporter_id = ${userId} AND created_at > ${new Date(now.getTime() - HOUR)}`;
  if (r!.n >= LIMITS.reportsPerHour) throw limited("You've sent a lot of reports in the last hour. Try again later.");
}

export async function requireUnderUploadLimit(sql: Sql, userId: string, now: Date) {
  const [r] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM media WHERE uploader_id = ${userId} AND created_at > ${new Date(now.getTime() - HOUR)}`;
  if (r!.n >= LIMITS.uploadsPerHour) throw limited(`You can add up to ${LIMITS.uploadsPerHour} photos an hour. Try again later.`);
}

/** Append-only record of moderator and admin actions. */
export async function audit(sql: Queryable, e: { actorId: string | null; action: string; entityType: string; entityId: string | null; before?: unknown; after?: unknown; now: Date }) {
  await sql`
    INSERT INTO audit_log (actor_id, action, entity_type, entity_id, before, after, created_at)
    VALUES (${e.actorId}, ${e.action}, ${e.entityType}, ${e.entityId},
            ${e.before === undefined ? null : sql.json(e.before as never)}, ${e.after === undefined ? null : sql.json(e.after as never)}, ${e.now})`;
}
