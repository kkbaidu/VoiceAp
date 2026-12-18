import type { Sql } from "../db/client.js";
import { feedFilters } from "./safety.js";
import { notAwaitingReview } from "./screening.js";

/** For You ranking (docs/07 §1.2). Every number that shapes the feed is here. */
export const RANK = {
  windowHours: 48,
  /** Newest voices considered, and how many ranked ones are kept. */
  maxCandidates: 2000,
  maxRanked: 300,
  /** Different people, never the author: replying to your own voice doesn't lift it. */
  engagement: { like: 1, reply: 3, revoice: 2, quote: 2.5 },
  affinity: { follow: 1, interacted: 0.5, network: 0.3 },
  interactedDays: 14,
  freshnessHours: 6,
  freshnessPower: 1.5,
  /** New members with reports that moderators haven't cleared. */
  reportedNewMember: 0.5,
  /** Voices you've already liked, replied to, quoted or revoiced. Low enough to outweigh the lift your own action gives. */
  alreadyEngaged: 0.25,
  newMemberDays: 7,
  /** Your own voice leads your feed this long, so you can see it was posted. After that it isn't shown to you here. */
  ownFirstMinutes: 10,
} as const;

/** Rules for mixing the ranked voices, per block or window of 10. */
export const MIX = {
  window: 10,
  maxPerAuthor: 2,
  maxPerTag: 3,
  /** At least this many of every 10 from people you follow, once you follow enough people. */
  followedPerBlock: 3,
  followedFrom: 20,
  /** Positions (from 0) that go to a new member if none has appeared yet since the last one. */
  newMemberAt: [4, 14],
} as const;

export interface Ranked { id: string; authorId: string; tags: string[]; followed: boolean; newMember: boolean; own: boolean }

const HOUR = 3_600_000;
export const windowStart = (asOf: Date) => new Date(asOf.getTime() - RANK.windowHours * HOUR);

/** The viewer's candidates, best first. Filters (blocks, mutes, muted words) are the same as every feed's. */
export async function rankCandidates(sql: Sql, viewer: string, communityId: string, asOf: Date): Promise<{ items: Ranked[]; follows: number }> {
  const start = windowStart(asOf);
  const recently = new Date(asOf.getTime() - RANK.interactedDays * 24 * HOUR);
  const newSince = new Date(asOf.getTime() - RANK.newMemberDays * 24 * HOUR);
  const { engagement: e, affinity: a } = RANK;
  const [items, [f]] = await Promise.all([
    sql<Ranked[]>`
      WITH followed AS (SELECT followee_id AS id FROM follows WHERE follower_id = ${viewer}),
      mine AS ( -- voices the viewer acted on
        SELECT l.post_id AS id FROM likes l WHERE l.user_id = ${viewer} AND l.created_at > ${recently}
        UNION
        SELECT t.id FROM posts v CROSS JOIN LATERAL unnest(ARRAY[v.reply_to_id, v.quote_of_id, v.revoice_of_id]) AS t(id)
        WHERE v.author_id = ${viewer} AND v.created_at > ${recently} AND v.deleted_at IS NULL AND t.id IS NOT NULL
      ),
      interacted AS (SELECT DISTINCT p.author_id AS id FROM mine JOIN posts p ON p.id = mine.id),
      network AS ( -- voices that people the viewer follows acted on
        SELECT l.post_id AS id FROM likes l WHERE l.user_id IN (SELECT id FROM followed) AND l.created_at > ${start}
        UNION
        SELECT t.id FROM posts v CROSS JOIN LATERAL unnest(ARRAY[v.reply_to_id, v.quote_of_id, v.revoice_of_id]) AS t(id)
        WHERE v.author_id IN (SELECT id FROM followed) AND v.created_at > ${start}
          AND v.deleted_at IS NULL AND v.moderation_state = 'visible' AND t.id IS NOT NULL
      ),
      candidates AS (
        SELECT p.id, p.author_id, p.created_at, p.like_count, p.revoice_count,
               p.author_id = ${viewer} AS own,
               EXTRACT(EPOCH FROM ${asOf}::timestamptz - p.created_at) / 3600.0 AS age
        FROM posts p
        WHERE p.community_id = ${communityId} AND p.kind IN ('original','quote')
          AND p.deleted_at IS NULL AND p.moderation_state = 'visible'
          AND (p.author_id = ${viewer} OR ${notAwaitingReview(sql)}) -- authors shouldn't find out by its absence
          AND p.created_at > ${start} AND p.created_at <= ${asOf}
          AND (p.author_id <> ${viewer} OR p.created_at > ${new Date(asOf.getTime() - RANK.ownFirstMinutes * 60_000)})
          AND ${feedFilters(sql, viewer, asOf)}
        ORDER BY p.created_at DESC LIMIT ${RANK.maxCandidates}
      ),
      signals AS (
        SELECT c.*,
               c.author_id IN (SELECT id FROM followed) AS followed,
               c.author_id IN (SELECT id FROM interacted) AS interacted,
               c.id IN (SELECT id FROM network) AS network,
               c.id IN (SELECT id FROM mine) AS engaged,
               COALESCE(m.verified_at > ${newSince}, false) AS new_member,
               c.like_count - (EXISTS (SELECT 1 FROM likes l WHERE l.post_id = c.id AND l.user_id = c.author_id))::int AS likes,
               c.revoice_count - (EXISTS (SELECT 1 FROM posts r WHERE r.author_id = c.author_id AND r.revoice_of_id = c.id
                                            AND r.kind = 'revoice' AND r.deleted_at IS NULL))::int AS revoices,
               (SELECT count(DISTINCT r.author_id) FROM posts r WHERE r.root_id = c.id AND r.author_id <> c.author_id
                  AND r.deleted_at IS NULL AND r.moderation_state = 'visible') AS replies,
               (SELECT count(DISTINCT q.author_id) FROM posts q WHERE q.quote_of_id = c.id AND q.author_id <> c.author_id
                  AND q.deleted_at IS NULL AND q.moderation_state = 'visible') AS quotes
        FROM candidates c LEFT JOIN memberships m ON m.user_id = c.author_id AND m.community_id = ${communityId}
      ),
      judged AS (
        SELECT s.*, s.new_member AND EXISTS (
                 SELECT 1 FROM moderation_cases mc WHERE mc.target_user_id = s.author_id AND mc.community_id = ${communityId}
                   AND (mc.status = 'open' OR EXISTS (SELECT 1 FROM moderation_actions ma WHERE ma.case_id = mc.id AND ma.action <> 'no_action'
                          AND NOT EXISTS (SELECT 1 FROM appeals ap WHERE ap.action_id = ma.id AND ap.status = 'overturned')))) AS reported
        FROM signals s
      )
      SELECT j.id, j.author_id AS "authorId", j.followed, j.own, j.new_member AND NOT j.reported AS "newMember",
             ARRAY(SELECT h.tag::text FROM post_hashtags ph JOIN hashtags h ON h.id = ph.hashtag_id WHERE ph.post_id = j.id) AS tags
      FROM judged j
      ORDER BY j.own DESC,
        (1 + ln(1 + ${e.like}::float * GREATEST(j.likes, 0) + ${e.reply}::float * j.replies
                  + ${e.revoice}::float * GREATEST(j.revoices, 0) + ${e.quote}::float * j.quotes))
        * (1 + ${a.follow}::float * j.followed::int + ${a.interacted}::float * j.interacted::int + ${a.network}::float * j.network::int)
        / power(1 + j.age / ${RANK.freshnessHours}::float, ${RANK.freshnessPower}::float)
        * CASE WHEN j.reported THEN ${RANK.reportedNewMember}::float ELSE 1 END
        * CASE WHEN j.engaged THEN ${RANK.alreadyEngaged}::float ELSE 1 END DESC,
        j.created_at DESC, j.id DESC
      LIMIT ${RANK.maxRanked}`,
    sql<{ n: number }[]>`SELECT count(*)::int AS n FROM follows WHERE follower_id = ${viewer}`,
  ]);
  return { items, follows: f!.n };
}

/**
 * Mix ranked voices so no one person or topic fills the screen. Takes the best voice allowed at each position;
 * when the rules leave nothing, takes the best one anyway, so no voice is ever lost.
 */
export function mix(items: Ranked[], follows: number): string[] {
  const left = [...items];
  const out: Ranked[] = [];
  const take = (ok: (r: Ranked) => boolean) => {
    const i = left.findIndex(ok);
    return i < 0 ? false : (out.push(left.splice(i, 1)[0]!), true);
  };
  while (left.length) {
    const recent = out.slice(-(MIX.window - 1));
    const allowed = (r: Ranked) => r.own || (recent.filter((x) => x.authorId === r.authorId).length < MIX.maxPerAuthor
      && r.tags.every((t) => recent.filter((x) => x.tags.includes(t)).length < MIX.maxPerTag));

    if ((MIX.newMemberAt as readonly number[]).includes(out.length) && !recent.some((r) => r.newMember)
      && take((r) => r.newMember && allowed(r))) continue;

    if (follows >= MIX.followedFrom) {
      const at = out.length % MIX.window;
      const have = at ? out.slice(-at).filter((r) => r.followed).length : 0;
      const mustBeFollowed = MIX.window - at <= MIX.followedPerBlock - have;
      if (mustBeFollowed && take((r) => r.followed && allowed(r))) continue;
    }
    if (!take(allowed)) take(() => true);
  }
  return out.map((r) => r.id);
}
