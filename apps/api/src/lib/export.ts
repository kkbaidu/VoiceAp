import { Readable } from "node:stream";
import { ZipFile } from "yazl";
import type { Sql } from "../db/client.js";
import { esc } from "./html.js";
import { filePath } from "./media.js";
import type { Storage } from "./storage.js";

type Json = Record<string, unknown>;
interface Photo { file: string; alt: string | null }
interface Voice {
  id: string; kind: string; body: string; createdAt: Date; deletedAt: Date | null; state: string; community: string;
  replyTo: string | null; quoteOf: string | null; revoiceOf: string | null; photos: Photo[];
  likeCount: number; replyCount: number; revoiceCount: number; quoteCount: number;
}

const NOT_INCLUDED = [
  "Reports other people sent about you, to protect them.",
  "Who made a moderation decision, and whether our automatic check asked a moderator to look at a voice.",
  "Voices written by other people, even if you liked, saved or replied to them.",
  "Photos that moderators took down.",
  "Your password. We only keep a scrambled form that can't be turned back.",
];

/** Everything we hold about one person, read at a single moment. */
export async function collectData(sql: Sql, userId: string, now: Date) {
  return sql.begin("isolation level repeatable read read only", async (tx) => {
    const [account] = await tx<{ email: string; createdAt: Date }[]>`
      SELECT login_email::text AS email, created_at AS "createdAt" FROM users WHERE id = ${userId}`;
    const [profile] = await tx<{ handle: string; displayName: string; bio: string; avatar: string | null; banner: string | null }[]>`
      SELECT pr.handle::text AS handle, pr.display_name AS "displayName", pr.bio, pr.programme, pr.hall, pr.year,
             pr.allow_sharing AS "allowSharing", pr.follower_count AS "followerCount", pr.following_count AS "followingCount",
             'photos/' || pr.avatar_media_id || '.webp' AS avatar, 'photos/' || pr.banner_media_id || '.webp' AS banner
      FROM profiles pr WHERE pr.user_id = ${userId}`;
    const emails = await tx<Json[]>`
      SELECT email::text AS email, verified_at AS "verifiedAt", last_verified_at AS "lastVerifiedAt" FROM user_emails WHERE user_id = ${userId}`;
    const memberships = await tx<Json[]>`
      SELECT c.name AS community, m.role, m.affiliation, m.status, m.verified_method AS "verifiedMethod", m.verified_at AS "verifiedAt",
             m.expires_at AS "expiresAt", m.rules_accepted_at AS "rulesAcceptedAt"
      FROM memberships m JOIN communities c ON c.id = m.community_id WHERE m.user_id = ${userId}`;
    const verificationRequests = await tx<Json[]>`
      SELECT email::text AS email, method, status, created_at AS "createdAt" FROM verification_requests WHERE user_id = ${userId} ORDER BY created_at`;
    const voices = await tx<Voice[]>`
      SELECT p.id, p.kind, p.body, p.created_at AS "createdAt", p.deleted_at AS "deletedAt", p.moderation_state AS state, c.name AS community,
             p.shareable, p.reply_to_id AS "replyTo", p.quote_of_id AS "quoteOf", p.revoice_of_id AS "revoiceOf",
             p.like_count AS "likeCount", p.reply_count AS "replyCount", p.revoice_count AS "revoiceCount", p.quote_count AS "quoteCount",
             CASE WHEN p.moderation_state IN ('hidden','removed') THEN '[]'::json ELSE
               COALESCE((SELECT json_agg(json_build_object('file', 'photos/' || me.id || '.webp', 'alt', me.alt_text) ORDER BY pm.position)
                         FROM post_media pm JOIN media me ON me.id = pm.media_id WHERE pm.post_id = p.id), '[]'::json) END AS photos
      FROM posts p JOIN communities c ON c.id = p.community_id WHERE p.author_id = ${userId} ORDER BY p.id DESC`;
    // Pointers to other people's voices, and only while those can still be seen.
    const pointers = (table: "likes" | "bookmarks") => tx<Json[]>`
      SELECT x.post_id AS "voiceId", pr.handle::text AS author, x.created_at AS "createdAt"
      FROM ${tx(table)} x JOIN posts p ON p.id = x.post_id JOIN profiles pr ON pr.user_id = p.author_id
      WHERE x.user_id = ${userId} AND p.deleted_at IS NULL AND p.moderation_state IN ('visible','limited') ORDER BY x.created_at DESC`;
    const people = (table: "follows" | "blocks" | "mutes", mine: string, other: string) => tx<Json[]>`
      SELECT pr.handle::text AS handle, x.created_at AS "createdAt" FROM ${tx(table)} x
      JOIN profiles pr ON pr.user_id = x.${tx(other)} JOIN users u ON u.id = pr.user_id AND u.status = 'active'
      WHERE x.${tx(mine)} = ${userId} ORDER BY x.created_at DESC`;
    const decisions = await tx<Json[]>`
      SELECT a.action, mc.target_type AS about, CASE WHEN mc.target_type = 'post' THEN mc.target_id END AS "voiceId", r.title AS rule,
             a.user_message AS message, a.removed_photos AS "removedPhotos", a.created_at AS "createdAt",
             (SELECT json_agg(json_build_object('kind', s.kind, 'startsAt', s.starts_at, 'endsAt', s.ends_at, 'cancelledAt', s.revoked_at))
                FROM sanctions s WHERE s.action_id = a.id) AS sanctions,
             CASE WHEN ap.id IS NULL THEN NULL ELSE json_build_object('statement', ap.statement, 'status', ap.status, 'message', ap.user_message,
               'createdAt', ap.created_at, 'decidedAt', ap.decided_at) END AS appeal
      FROM moderation_actions a JOIN moderation_cases mc ON mc.id = a.case_id
      LEFT JOIN community_rules r ON r.id = a.rule_id LEFT JOIN appeals ap ON ap.action_id = a.id
      WHERE mc.target_user_id = ${userId} AND a.action <> 'no_action' ORDER BY a.created_at`;
    const reportsSent = await tx<Json[]>`
      SELECT target_type AS about, reason, details, created_at AS "createdAt" FROM reports WHERE reporter_id = ${userId} ORDER BY created_at`;
    const [notificationSettings] = await tx<Json[]>`
      SELECT replies, mentions, quotes, revoices, likes, follows, previews FROM notification_prefs WHERE user_id = ${userId}`;
    const devices = await tx<Json[]>`SELECT platform, created_at AS "addedAt" FROM devices WHERE user_id = ${userId}`;
    const signIns = await tx<Json[]>`
      SELECT user_agent AS app, created_at AS "createdAt", revoked_at AS "endedAt", expires_at AS "expiresAt" FROM sessions WHERE user_id = ${userId} ORDER BY created_at DESC`;
    const mutedWords = await tx<Json[]>`SELECT phrase::text AS phrase, created_at AS "createdAt", expires_at AS "expiresAt" FROM muted_words WHERE user_id = ${userId}`;
    const photos = await tx<{ id: string; key: string; purpose: string }[]>`
      SELECT me.id, me.key, me.purpose FROM media me WHERE me.uploader_id = ${userId} AND (
        EXISTS (SELECT 1 FROM profiles pr WHERE me.id IN (pr.avatar_media_id, pr.banner_media_id))
        OR EXISTS (SELECT 1 FROM post_media pm JOIN posts p ON p.id = pm.post_id WHERE pm.media_id = me.id AND p.moderation_state NOT IN ('hidden','removed')))`;
    return {
      photos: [...photos],
      data: {
        madeAt: now, notIncluded: NOT_INCLUDED, account: account!, profile: profile!, emails, memberships, verificationRequests, voices,
        likes: await pointers("likes"), bookmarks: await pointers("bookmarks"),
        following: await people("follows", "follower_id", "followee_id"), followers: await people("follows", "followee_id", "follower_id"),
        blocked: await people("blocks", "blocker_id", "blocked_id"), muted: await people("mutes", "muter_id", "muted_id"), mutedWords,
        moderationDecisions: decisions, reportsSent, notificationSettings: notificationSettings ?? null, devices, signIns,
      },
    };
  });
}

type Data = Awaited<ReturnType<typeof collectData>>["data"];

const when = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Accra" }).format(d);
const KIND: Record<string, string> = { reply: "Reply", quote: "Quote", revoice: "You revoiced a voice" };

/** A page anyone can open and read; data.json has the same and more, for computers. */
function readablePage(d: Data, have: Set<string>): string {
  const voice = (v: Voice) => {
    const notes = [KIND[v.kind], v.deletedAt && "Deleted by you", ["hidden", "removed"].includes(v.state) && "Not visible to others"].filter(Boolean).join(" · ");
    return `<article><p class="m">${when(v.createdAt)}${notes ? ` · ${notes}` : ""}</p>${v.body ? `<p>${esc(v.body)}</p>` : ""}${
      v.photos.filter((p) => have.has(p.file)).map((p) => `<img src="${p.file}" alt="${esc(p.alt ?? "")}">`).join("")}</article>`;
  };
  const count = (label: string, list: unknown[]) => `<li>${label}: ${list.length}</li>`;
  const p = d.profile;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Your VoiceAp data</title><style>
:root{color-scheme:light dark}body{font:17px/1.5 system-ui,sans-serif;max-width:640px;margin:0 auto;padding:24px 16px;overflow-wrap:anywhere}
article{border-top:1px solid #8886;padding:8px 0}article p{white-space:pre-wrap;margin:4px 0}.m{opacity:.75;font-size:15px}img{max-width:100%;border-radius:12px;margin:4px 0}.avatar{width:96px;border-radius:50%}
</style></head><body><h1>Your VoiceAp data</h1><p class="m">Made on ${when(d.madeAt)}. Keep it somewhere safe: it has private things in it.</p>
${p.avatar && have.has(p.avatar) ? `<img class="avatar" src="${p.avatar}" alt="">` : ""}<h2>${esc(p.displayName)} (@${esc(p.handle)})</h2>${p.bio ? `<p>${esc(p.bio)}</p>` : ""}
<ul><li>Sign-in email: ${esc(d.account.email)}</li>${d.emails.map((e) => `<li>Verified email: ${esc(String(e.email))}</li>`).join("")}<li>Joined: ${when(d.account.createdAt)}</li>
${count("Following", d.following)}${count("Followers", d.followers)}${count("Likes", d.likes)}${count("Bookmarks", d.bookmarks)}${count("Blocked accounts", d.blocked)}${count("Muted accounts", d.muted)}${count("Muted words", d.mutedWords)}${count("Reports you sent", d.reportsSent)}${count("Moderation decisions about you", d.moderationDecisions)}</ul>
<p>The full lists are in the file data.json.</p><h2>Not included</h2><ul>${NOT_INCLUDED.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
<h2>Your voices (${d.voices.length})</h2>${d.voices.map(voice).join("\n")}</body></html>`;
}

/** The zip, made as it's sent. Photos are read one at a time, so a big account doesn't fill the server's memory. */
export async function exportZip(d: { sql: Sql; storage: Storage }, userId: string, now: Date): Promise<Readable> {
  const { data, photos } = await collectData(d.sql, userId, now);
  const zip = new ZipFile();
  const names = new Set(photos.map((p) => `photos/${p.id}.webp`));
  zip.addBuffer(Buffer.from(readablePage(data, names)), "Your VoiceAp data.html", { mtime: now });
  zip.addBuffer(Buffer.from(JSON.stringify(data, null, 2)), "data.json", { mtime: now });
  for (const p of photos) {
    // Already compressed. A file that has just been erased is left empty rather than spoiling the rest.
    zip.addReadStreamLazy(`photos/${p.id}.webp`, { mtime: now, compress: false }, (done) => {
      d.storage.get(filePath(p.key, p.purpose === "post" ? "full" : p.purpose)).then((file) => done(null, Readable.from([file ?? Buffer.alloc(0)], { objectMode: false })), (e) => done(e, Readable.from([])));
    });
  }
  const out = zip.outputStream as Readable;
  zip.on("error", (e: Error) => out.destroy(e));
  zip.end();
  return out;
}
