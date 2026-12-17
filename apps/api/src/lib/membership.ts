import type { Sql } from "../db/client.js";
import { ApiError, notFound } from "./errors.js";

export interface CommunityRow { id: string; slug: string; name: string; short_name: string }

export async function getCommunity(sql: Sql, slug: string): Promise<CommunityRow> {
  const [c] = await sql<CommunityRow[]>`
    SELECT id, slug, name, short_name FROM communities WHERE slug = ${slug} AND status <> 'archived'`;
  if (!c) throw notFound("That community");
  return c;
}

/**
 * Load the community and check the user is an active, unexpired member.
 * With `mustAcceptRules`, also require that they accepted the community rules (needed to post).
 */
export async function requireMember(
  sql: Sql, userId: string, slug: string, now: Date, opts: { mustAcceptRules?: boolean } = {},
): Promise<CommunityRow> {
  const community = await getCommunity(sql, slug);
  const [m] = await sql<{ status: string; expires_at: Date | null; rules_accepted_at: Date | null }[]>`
    SELECT status, expires_at, rules_accepted_at FROM memberships
    WHERE user_id = ${userId} AND community_id = ${community.id}`;
  const expired = m?.expires_at != null && m.expires_at <= now;
  if (!m || m.status !== "active" || expired) {
    throw new ApiError(403, "membership_required", `Verify that you belong to ${community.short_name} to see and join this conversation.`);
  }
  if (opts.mustAcceptRules && !m.rules_accepted_at) {
    throw new ApiError(403, "rules_not_accepted", `Accept the ${community.short_name} community rules before posting.`);
  }
  return community;
}
