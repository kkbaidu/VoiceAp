import type { FastifyBaseLogger } from "fastify";
import type { Ctx } from "../app.js";
import type { Sql } from "../db/client.js";
import { ApiError } from "./errors.js";
import { mailCode } from "./mailer.js";
import { cancelSignInCode, newSignInCode } from "./web-codes.js";

export interface Moderator {
  handle: string;
  displayName: string;
  communities: { slug: string; shortName: string }[];
  /** Where codes go: the community email, not the sign-in one, which may be all a thief needs to reset the password. */
  email: string | null;
}

/** Where this person is a moderator now, or null if nowhere. */
export async function findModerator(sql: Sql, userId: string, now: Date): Promise<Moderator | null> {
  const [me] = await sql<{ handle: string; displayName: string; communities: { slug: string; shortName: string; email: string | null }[] | null }[]>`
    SELECT pr.handle, pr.display_name AS "displayName",
      (SELECT json_agg(json_build_object('slug', c.slug, 'shortName', c.short_name, 'email', e.email) ORDER BY c.name)
         FROM memberships m JOIN communities c ON c.id = m.community_id
         LEFT JOIN user_emails e ON e.id = m.verified_via_email_id AND e.user_id = m.user_id AND e.verified_at IS NOT NULL
         WHERE m.user_id = pr.user_id AND m.role IN ('moderator','admin') AND m.status = 'active'
           AND (m.expires_at IS NULL OR m.expires_at > ${now})) AS communities
    FROM profiles pr WHERE pr.user_id = ${userId}`;
  if (!me?.communities) return null;
  return {
    handle: me.handle, displayName: me.displayName,
    communities: me.communities.map(({ slug, shortName }) => ({ slug, shortName })),
    email: me.communities.find((c) => c.email)?.email ?? null,
  };
}

/** "k•••@st.ug.edu.gh" */
export const maskEmail = (email: string) => `${email[0]}•••@${email.split("@")[1]}`;

/** Email a moderator a code. `purpose` finishes "Your code to …". The web page and the app share the same limits. */
export async function sendModeratorCode(ctx: Ctx, log: FastifyBaseLogger, userId: string, m: Moderator, purpose: string) {
  if (!m.email) throw new ApiError(403, "forbidden", "This account has no verified community email to send a code to. Ask the VoiceAp team.");
  const { id, ticket, code, expiresAt } = await newSignInCode({ sql: ctx.sql, secret: ctx.config.OTP_SECRET, now: ctx.now() }, userId);
  await mailCode(ctx.mailer, log, {
    to: m.email,
    subject: `${code} is your VoiceAp moderator code`,
    text: [
      `Your code to ${purpose} is: ${code}`, "",
      "It expires in 10 minutes. Don't share it with anyone: VoiceAp will never ask you for it.", "",
      "If this wasn't you, someone knows your password. Choose a new one now: open the app's sign-in page and tap \"Forgot password?\".",
    ].join("\n"),
  }, () => cancelSignInCode(ctx.sql, id)); // never arrived, so it doesn't count towards the limit
  return { ticket, sentTo: maskEmail(m.email), expiresAt };
}
