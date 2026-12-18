import type { FastifyInstance } from "fastify";
import { confirmVerificationSchema, startVerificationSchema } from "@voiceap/shared";
import type { Ctx } from "../app.js";
import type { Queryable } from "../db/client.js";
import { mailCode } from "../lib/mailer.js";
import { ApiError, notFound } from "../lib/errors.js";
import { parse } from "../lib/validate.js";
import { generateOtp, hashOtp, safeEqualHex } from "../lib/crypto.js";
import { applyCarriedSanctions } from "../lib/accounts.js";
import { newId } from "../lib/ids.js";
import { getCommunity } from "../lib/membership.js";

const CODE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_EMAIL_PER_HOUR = 3;
const MAX_CODES_PER_USER_PER_DAY = 5;

type Params = { slug: string };

/**
 * Moderator codes go to the verified email, so someone with only a moderator's password must not be able to put
 * their own address there. Verifying the same one again is fine.
 */
async function swapsModeratorEmail(sql: Queryable, userId: string, communityId: string, email: string): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM memberships m LEFT JOIN user_emails e ON e.id = m.verified_via_email_id
    WHERE m.user_id = ${userId} AND m.community_id = ${communityId} AND m.role IN ('moderator','admin') AND e.email IS DISTINCT FROM ${email}`;
  return rows.length > 0;
}
const moderatorEmail = () => new ApiError(403, "forbidden", "Moderators can't change their verified email here, because sign-in codes go to it. Ask the VoiceAp team.");

export function communityRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;

  app.get<{ Params: Params }>("/communities/:slug", async (req) => {
    const c = await getCommunity(sql, req.params.slug);
    const rules = await sql`SELECT position, title, body FROM community_rules WHERE community_id = ${c.id} ORDER BY position`;
    return { data: { slug: c.slug, name: c.name, shortName: c.short_name, verificationMethods: ["email_domain"], rules } };
  });

  app.get("/me/memberships", async (req) => {
    const userId = await ctx.requireUser(req);
    const rows = await sql`
      SELECT c.slug, c.name, c.short_name AS "shortName", m.role, m.affiliation, m.status,
             m.expires_at AS "expiresAt", m.rules_accepted_at IS NOT NULL AS "rulesAccepted"
      FROM memberships m JOIN communities c ON c.id = m.community_id
      WHERE m.user_id = ${userId} ORDER BY c.name`;
    return { data: rows };
  });

  // Step 1: user enters an institutional email; we email a one-time code.
  app.post<{ Params: Params }>("/communities/:slug/verifications", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const { email } = parse(startVerificationSchema, req.body);
    const community = await getCommunity(sql, req.params.slug);
    const domain = email.split("@")[1]!;
    const now = ctx.now();

    // Exact domain match only, so look-alikes such as ug.edu.gh.example.com fail.
    const [rule] = await sql<{ default_affiliation: string }[]>`
      SELECT default_affiliation FROM community_domains WHERE community_id = ${community.id} AND domain = ${domain}`;
    if (!rule) {
      const domains = await sql<{ domain: string }[]>`SELECT domain FROM community_domains WHERE community_id = ${community.id} ORDER BY domain`;
      throw new ApiError(422, "invalid_domain",
        `Use your ${community.short_name} email (${domains.map((d) => "@" + d.domain).join(" or ")}).`);
    }

    const [owner] = await sql<{ user_id: string }[]>`
      SELECT user_id FROM user_emails WHERE email = ${email} AND verified_at IS NOT NULL`;
    if (owner && owner.user_id !== userId) {
      throw new ApiError(409, "email_already_verified", "This email already verifies another VoiceAp account. Sign in to that account instead.");
    }

    if (await swapsModeratorEmail(sql, userId, community.id, email)) throw moderatorEmail();

    const [counts] = await sql<{ perEmail: number; perUser: number }[]>`
      SELECT
        count(*) FILTER (WHERE email = ${email} AND created_at > ${new Date(now.getTime() - 3_600_000)})::int AS "perEmail",
        count(*) FILTER (WHERE user_id = ${userId} AND created_at > ${new Date(now.getTime() - 86_400_000)})::int AS "perUser"
      FROM verification_requests
      WHERE email = ${email} OR user_id = ${userId}`;
    const { perEmail, perUser } = counts!;
    if (perEmail >= MAX_CODES_PER_EMAIL_PER_HOUR || perUser >= MAX_CODES_PER_USER_PER_DAY) {
      throw new ApiError(429, "rate_limited", "Too many codes requested. Wait a while and try again.");
    }

    const id = newId();
    const code = generateOtp();
    const expiresAt = new Date(now.getTime() + CODE_TTL_MS);
    await sql`
      INSERT INTO verification_requests (id, user_id, community_id, method, email, code_hash, expires_at, created_at)
      VALUES (${id}, ${userId}, ${community.id}, 'email_domain', ${email}, ${hashOtp(ctx.config.OTP_SECRET, id, code)}, ${expiresAt}, ${now})`;

    await mailCode(ctx.mailer, req.log, {
      to: email,
      subject: `${code} is your VoiceAp ${community.short_name} code`,
      text: [
        `Your VoiceAp ${community.short_name} verification code is: ${code}`,
        "",
        "It expires in 10 minutes.",
        "Other people on VoiceAp never see this email address.",
        "",
        "If you didn't request this, you can ignore this email.",
      ].join("\n"),
    }, () => sql`DELETE FROM verification_requests WHERE id = ${id}`);

    return reply.status(202).send({ data: { verificationId: id, email, expiresAt } });
  });

  // Step 2: user types the code back; on success they become an active member.
  app.post<{ Params: { id: string } }>("/verifications/:id/confirm", async (req) => {
    const userId = await ctx.requireUser(req);
    const { code } = parse(confirmVerificationSchema, req.body);
    const now = ctx.now();

    const result = await sql.begin(async (tx) => {
      const [v] = await tx<{ id: string; community_id: string; email: string; status: string; code_hash: string; attempts: number; expires_at: Date }[]>`
        SELECT id, community_id, email, status, code_hash, attempts, expires_at FROM verification_requests
        WHERE id = ${req.params.id} AND user_id = ${userId} FOR UPDATE`;
      if (!v || v.status !== "pending") throw notFound("That verification");
      if (v.expires_at <= now) throw new ApiError(410, "code_expired", "That code has expired. Request a new one.");
      if (v.attempts >= MAX_ATTEMPTS) throw new ApiError(429, "too_many_attempts", "Too many wrong codes. Request a new one.");

      if (!safeEqualHex(hashOtp(ctx.config.OTP_SECRET, v.id, code), v.code_hash)) {
        // Return (not throw) so the attempt counter is committed: a throw would roll it back.
        await tx`UPDATE verification_requests SET attempts = attempts + 1 WHERE id = ${v.id}`;
        const left = MAX_ATTEMPTS - v.attempts - 1;
        return { wrongCode: true as const, left };
      }

      const domain = v.email.split("@")[1]!;
      const [rule] = await tx<{ default_affiliation: string; membership_valid_days: number }[]>`
        SELECT default_affiliation, membership_valid_days FROM community_domains
        WHERE community_id = ${v.community_id} AND domain = ${domain}`;
      if (!rule) throw new ApiError(422, "invalid_domain", "This email domain is no longer accepted.");

      if (await swapsModeratorEmail(tx, userId, v.community_id, v.email)) throw moderatorEmail();

      // The email might have been claimed by another account while this code was pending.
      const [emailRow] = await tx<{ id: string; user_id: string }[]>`
        INSERT INTO user_emails (id, user_id, email, domain, verified_at, last_verified_at)
        VALUES (${newId()}, ${userId}, ${v.email}, ${domain}, ${now}, ${now})
        ON CONFLICT (email) DO UPDATE SET last_verified_at = EXCLUDED.last_verified_at,
          verified_at = COALESCE(user_emails.verified_at, EXCLUDED.verified_at)
          WHERE user_emails.user_id = EXCLUDED.user_id
        RETURNING id, user_id`;
      if (!emailRow) throw new ApiError(409, "email_already_verified", "This email already verifies another VoiceAp account.");

      const expiresAt = new Date(now.getTime() + rule.membership_valid_days * 86_400_000);
      const banned = await applyCarriedSanctions(tx, { userId, communityId: v.community_id, email: v.email, secret: ctx.config.OTP_SECRET, now });
      const [m] = await tx`
        INSERT INTO memberships (id, user_id, community_id, affiliation, status, verified_via_email_id, verified_method, verified_at, expires_at)
        VALUES (${newId()}, ${userId}, ${v.community_id}, ${rule.default_affiliation}, ${banned ? "banned" : "active"}, ${emailRow.id}, 'email_domain', ${now}, ${expiresAt})
        ON CONFLICT (user_id, community_id) DO UPDATE SET
          status = CASE WHEN memberships.status IN ('banned','suspended') THEN memberships.status ELSE EXCLUDED.status END,
          affiliation = EXCLUDED.affiliation, verified_via_email_id = EXCLUDED.verified_via_email_id,
          verified_at = EXCLUDED.verified_at, expires_at = EXCLUDED.expires_at
        RETURNING affiliation, status, expires_at AS "expiresAt", rules_accepted_at IS NOT NULL AS "rulesAccepted"`;
      await tx`UPDATE verification_requests SET status = 'approved' WHERE id = ${v.id}`;
      return { data: { membership: m } };
    });
    if ("wrongCode" in result) {
      const left = result.left ?? 0;
      throw new ApiError(422, "code_invalid",
        left > 0 ? `That code isn't right. ${left} tries left.` : "That code isn't right. Request a new one.");
    }
    return result;
  });

  app.post<{ Params: Params }>("/communities/:slug/rules/accept", async (req, reply) => {
    const userId = await ctx.requireUser(req);
    const c = await getCommunity(sql, req.params.slug);
    const updated = await sql`
      UPDATE memberships SET rules_accepted_at = COALESCE(rules_accepted_at, ${ctx.now()})
      WHERE user_id = ${userId} AND community_id = ${c.id} AND status = 'active' RETURNING id`;
    if (updated.length === 0) throw new ApiError(403, "membership_required", `Verify your ${c.short_name} email first.`);
    return reply.status(204).send();
  });
}
