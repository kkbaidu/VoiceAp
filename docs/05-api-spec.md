# 05 — API Specification (v1)

REST + JSON over HTTPS. Base URL: `https://api.voiceap.app/v1` (placeholder domain).
A full OpenAPI 3.1 file (`openapi.yaml`) should be generated from code once the backend exists; this document is the design contract.

## 1. Conventions

| Topic | Convention |
|-------|-----------|
| Auth | `Authorization: Bearer <access_token>` (short-lived JWT, 15 min) + rotating refresh token (httpOnly cookie on web, secure storage on mobile) |
| Community scope | Community content lives under `/communities/{slug}/…` (e.g. `/communities/ug/posts`). The server checks the caller has an **active membership**. |
| Pagination | Cursor-based: `?cursor=<opaque>&limit=20` → response `{ data: [...], next_cursor: "..." \| null }` |
| IDs | UUIDv7 strings |
| Times | ISO 8601 UTC |
| Errors | `{ "error": { "code": "membership_required", "message": "…", "details": {…} } }` with proper HTTP status |
| Idempotency | `Idempotency-Key` header on `POST /posts` and uploads, so retries on bad networks don't double-post |
| Rate limits | `429` with `Retry-After`; headers `RateLimit-Limit`, `RateLimit-Remaining` |
| Versioning | URL prefix `/v1`; additive changes only within a version |

## 2. Endpoints

### 2.1 Auth
| Method | Path | Description |
|--------|------|-------------|
| POST | `/auth/signup` | `{ email \| phone, password, handle, display_name }` |
| POST | `/auth/login` | Email/phone + password → tokens. **Built:** a closed account gets 403 `account_deleted` for 30 days; sending `restore: true` brings it back. Too many wrong passwords get 429 `rate_limited` with `details.retryAt`, even if the next one is right (limits in [10-security-privacy](10-security-privacy.md)) |
| POST | `/auth/oauth/google` | Exchange Google ID token |
| POST | `/auth/refresh` | Rotate refresh token |
| POST | `/auth/logout` | Revoke current session |
| POST | `/auth/password/forgot` | **Built.** `{ email }` → 202 `{ expiresAt }`, the same whether or not the address has an account. 5 codes an hour per address |
| POST | `/auth/password/reset` | **Built.** `{ email, code, password }` → 204. Signs out every device. 5 wrong guesses cancel the codes |
| POST | `/me/delete` | **Built.** `{ password }` → `{ erasedAt }`. Closes the account at once and erases it after 30 days. Wrong passwords count towards the sign-in limit |
| POST | `/me/export` | **Built.** `{ password }` → 201 `{ id, expiresAt }`. 3 a day; wrong passwords count towards the sign-in limit; the account gets an email |
| GET | `/me/export/{id}` | **Built.** A zip with a readable page, `data.json` and photos, for 15 minutes |
| GET | `/auth/sessions` · DELETE `/auth/sessions/{id}` | See / revoke devices |

### 2.2 Communities & verification
| Method | Path | Description |
|--------|------|-------------|
| GET | `/communities?query=` | Discover communities (name, logo, member count, verification methods) |
| GET | `/communities/{slug}` | Community details, theme, rules |
| GET | `/me/memberships` | My communities, roles, affiliations, expiry |
| POST | `/communities/{slug}/verifications` | Start verification. Body: `{ method: "email_domain", email }` or `{ method: "invite_code", code }` or `{ method: "admin_approval", note }` |
| POST | `/verifications/{id}/confirm` | `{ code }` for OTP |
| POST | `/verifications/{id}/resend` | Resend OTP (rate-limited) |
| POST | `/communities/{slug}/rules/accept` | Accept rules (required before posting) |
| DELETE | `/communities/{slug}/membership` | Leave community |

### 2.3 Profiles & graph
| Method | Path | Description |
|--------|------|-------------|
| GET / PATCH | `/me/profile` | Read / update own profile. **Built:** `PATCH /me/profile` takes `{ displayName?, bio? (≤160), programme?, hall?, year? (1–8), allowSharing? }`; `""` or `null` clears an optional field; the handle can't change. `GET /me` and `GET /users/{handle}` return `programme`, `hall`, `year` |
| GET | `/users/{handle}` | Public profile (shows affiliation badges for shared communities only) |
| GET | `/communities/{slug}/users/{handle}/posts` | Profile posts in a community (tabs: `?tab=posts\|replies\|media\|likes`). **Built:** all of the person's visible voices, no `tab` yet; viewer must be a member |
| POST / DELETE | `/users/{id}/follow` | Follow / unfollow |
| GET | `/users/{id}/followers` · `/users/{id}/following` | Lists |
| POST / DELETE | `/users/{id}/block` · `/users/{id}/mute` | Block / mute. Mute takes `{ days?: 1\|7\|30 }`. **Built.** Blocking removes follows both ways and works in both directions; `GET /users/{handle}` returns `blockedByViewer`, `blocksViewer`, `mutedByViewer` |
| GET | `/me/blocks` · `/me/mutes` | People you blocked / muted. **Built** |
| GET / POST / DELETE | `/me/muted-words` | Muted words: `{ phrase, days? }`, whole-word match, any case, up to 200. **Built** (`DELETE /me/muted-words/{id}`) |

### 2.4 Posts
| Method | Path | Description |
|--------|------|-------------|
| POST | `/communities/{slug}/posts` | Create voice: `{ body, media_ids[], reply_to_id?, quote_of_id?, space_id?, poll? }`. **Built:** `{ body, media?: [{ id, alt? }], replyToId?, quoteOfId?, shareable? }` (reply or quote, not both; `shareable` defaults to false). Up to 4 photos; `body` may be empty if there are photos. A quote must be of a voice in the same community. @mentions of community members are recorded (up to 10) and notified; the person replied to or quoted isn't notified twice. The response has `support: true` next to `data` when the voice suggests its author may be at risk, so the app can offer help ([ADR-0016](adr/0016-word-check-asks-a-moderator.md)) |
| POST | `/posts/{id}/share` | **Built.** Public link for a voice: `{ url }`, the same for everyone. 403 `sharing_off` if its author keeps it to members |
| DELETE | `/posts/{id}/share` | **Built.** Author only: makes the voice members-only for good; its link stops working |
| GET | `/s/{key}` (no `/v1`) | **Built.** The public web page for one voice, with Open Graph tags for chat previews. No replies, counts or quoted voice. 404 page when deleted, moderated, switched off or the account is suspended |
| GET | `/posts/{id}` | Single post (membership checked against the post's community) |
| GET | `/posts/{id}/thread` | Ancestors + replies (paginated) |
| DELETE | `/posts/{id}` | Delete own post. **Built:** also lowers the reply/quote/revoice count of the voice it pointed at |
| POST / DELETE | `/posts/{id}/like` | Like / unlike |
| POST / DELETE | `/posts/{id}/revoice` | Revoice / undo. Returns `{ revoiced, revoiceCount }`. **Built:** once per voice; a revoice is a `kind: revoice` row that feeds return with the original in `revoiceOf` |
| POST / DELETE | `/posts/{id}/bookmark` | Bookmark / remove. Private, no notification, up to 1,000. **Built** |
| GET | `/posts/{id}/likes` · `/posts/{id}/revoices` · `/posts/{id}/quotes` | Engagement lists. **Built:** `/quotes` only |
| POST | `/posts/{id}/poll/vote` | `{ option_id }` |
| GET | `/me/bookmarks` | My bookmarks, most recently saved first. **Built** |

**Built post shape** adds `quoteOfId`, `revoiceOfId`, `revoiceCount`, `quoteCount`, `revoicedByViewer`, `bookmarkedByViewer`, `mentions` (handles that link), `media` (`[{ id, url, fullUrl, width, height, alt }]`), `quoted` (on quotes: the quoted voice, or `null` if deleted or hidden from you) and `revoiceOf` (on revoices). Feeds drop revoices of voices you can't or chose not to see (deleted, hidden, blocked, muted, muted words). Latest shows voices and quotes; Following and profiles also show replies and revoices. `link` is the card for the first link, the same shape as `/links/preview` returns; null when there is none or while the page is still being fetched (a few seconds after posting). `canShare` says whether Share works.

### 2.5 Timelines
| Method | Path | Description |
|--------|------|-------------|
| GET | `/communities/{slug}/timeline/for-you` | Best voices of the last 48 h for you, then older ones, newest first ([docs/07](07-feeds-and-trending.md)). The order stays fixed while you page; start again without a cursor to rank afresh. **Built** |
| GET | `/communities/{slug}/timeline/latest` | All voices and quotes, newest first. **Built** |
| GET | `/communities/{slug}/timeline/following` | Chronological, people I follow |
| GET | `/communities/{slug}/spaces/{space}/timeline` | Space feed (Phase 1.5) |
| GET | `/communities/{slug}/timeline/new-count?since=` | "N new voices" pill |

### 2.6 Trends & search
| Method | Path | Description |
|--------|------|-------------|
| GET | `/communities/{slug}/trends?space=` | Current trends plus a "Popular this week" fallback (see example below). **Built:** hashtags only, no `space` yet |
| GET | `/communities/{slug}/hashtags/{tag}/posts` | Voices with a hashtag, newest first; case-insensitive; returns `hashtag: { tag, display }`. **Built** |
| GET | `/communities/{slug}/trends/{term}/posts` | Posts for a phrase trend (Top / Latest). Later, with phrase trends |
| GET | `/communities/{slug}/search?q=&type=posts\|users\|hashtags` | Search within community, 2–80 characters. **Built:** `posts` are paged, newest first, and every word must match (word starts count); `users` and `hashtags` return one ranked list with no cursor. Members only; emails are never searched or returned |

### 2.7 Media
| Method | Path | Description |
|--------|------|-------------|
| POST | `/media?purpose=post\|avatar\|banner` | **Built.** Body is the raw JPEG, PNG or WebP (max 10 MB). Returns `{ id, width, height }`. Verified members only, 60 an hour. Each upload can be used once; unused ones are deleted after a day |
| GET | `/media/{key}/{feed\|full\|avatar\|banner}` | **Built.** The image as WebP, no sign-in needed (the random key protects it). 404 unless it's on a visible voice or is someone's current avatar or banner. Moderators get links with a `token` that work for one hour on hidden voices and removed profile photos |
| GET | `/media/{key}/link` | **Built.** Our copy of a linked page's picture. 404 unless a visible voice uses it, or the link is signed |
| POST | `/links/preview` | **Built.** `{ url }` → the card for Compose (`{ url, host, title, description, imageUrl }`), or `data: null`. Verified members only, 60 an hour |
| POST | `/media/uploads` | `{ kind, content_type, size }` → `{ media_id, upload_url, fields }` (presigned). Planned with cloud storage |
| POST | `/media/{id}/complete` | Tell the server the upload finished → processing starts. Planned with cloud storage |
| PATCH | `/media/{id}` | Set alt text. Not needed yet: alt text is sent with the voice |

Image links (`avatarUrl`, `bannerUrl`, `media[].url`, `media[].fullUrl`) are relative to the API host for now; clients must also accept absolute ones. `PATCH /me/profile` takes `avatarMediaId` and `bannerMediaId` (an upload id, or `null` to remove).

### 2.8 Notifications
| Method | Path | Description |
|--------|------|-------------|
| GET | `/notifications?filter=all\|mentions` | List, newest first: `{ id, type: like\|reply\|follow\|revoice\|quote\|mention\|moderation\|appeal\|case, read, createdAt, actor, post, case }`. `case` (`{ id, overdue, reasons }`) is an urgent case alert, for moderators only. **Built:** ungrouped; `mentions` = mentions, replies and quotes; hides voices that were deleted or hidden |
| POST | `/notifications/read` | Mark read: `{ upToId? }`, all if omitted → 204. **Built** |
| GET | `/notifications/unread-count` | Badge: `{ data: { count } }`. **Built** (the app polls every 30 s while open, and when a push arrives) |
| POST | `/me/devices` | `{ pushToken, platform: ios\|android }` → 204. Called each time the app opens. Tied to the login session: signing out stops pushes, and a phone belongs to whoever signed in on it last. **Built** |
| GET / PATCH | `/me/notification-prefs` | What to push: `{ replies, mentions, quotes, revoices, likes, follows, previews }`, all on by default. `previews` includes the voice's text. Moderator notices are always pushed, without saying what they are about. **Built** |

**How pushes are sent (built):** `notifications` doubles as the outbox. A worker in the API process picks up new rows every 3 seconds and sends them through Expo's push service, which hands them to Apple and Google. It skips anything already read, older than an hour, switched off, from blocked or muted people, or about a voice that is gone. Likes and revoices of one voice buzz at most once an hour. Rows are marked before sending, so a crash can lose a push but never repeats one. Phones that removed the app are forgotten. `PUSH_PROVIDER=off` (the default) sends nothing.

**To turn it on:** create an Expo account, run `npx eas-cli init` in `apps/mobile` (adds the project id to `app.json`), add Apple and Google push credentials with `npx eas-cli credentials`, build the app with EAS (Expo Go can't receive pushes on Android), and set `PUSH_PROVIDER=expo` on the server.

### 2.9 Safety & moderation
| Method | Path | Description | Who |
|--------|------|-------------|-----|
| POST | `/reports` | `{ targetType: post\|user, targetId, reason, details?, community? }`; reasons and severities in `REPORT_REASONS` (shared). Severity-5 reports hide the voice at once ([ADR-0015](adr/0015-auto-hide-on-severe-reports.md)). 20 per hour. **Built** | Any member |
| GET | `/communities/{slug}/mod/cases?status=open\|resolved` | Moderation queue, most severe then oldest first. `flags` lists what the automatic check found (`reason`, `matched`); they aren't counted in `reportCount`. `overdue` = urgent and undecided for an hour; `looking` = other moderators with it open now. **Built** | Moderators |
| GET | `/mod/cases/{id}` | Case detail; also marks you as looking at it for 3 minutes. Content (even hidden), reports (reporters anonymous), author history (strikes, past decisions), rules, and `ladder` (`strikes`, `laterStrikes`, `helpFirst`, `banned`), from which `suggestedStep` in the shared package gives the next step. **Built** | Moderators |
| POST | `/mod/cases/{id}/actions` | `{ action: no_action\|remove\|warn\|suspend\|ban, rule?, userMessage?, note?, suspensionHours?: 24\|72\|168, removePhotos? }`. A rule is required except for `no_action`. 422 on `note` if the penalty differs from the strike ladder's suggestion and no note says why ([ADR-0018](adr/0018-strike-ladder-suggests-moderators-decide.md)). On account cases `removePhotos` lists the ids from `target.photos` to take down; `remove` needs at least one. 422 if the person has changed the photo since. The author gets a `moderation` notification. **Built** | Moderators |
| GET / POST | `/communities/{slug}/mod/terms` | Words moderators want to hear about. `POST { phrase, reason }`; the same word again changes its reason. 500 at most. **Built** | Moderators |
| DELETE | `/communities/{slug}/mod/terms/{id}` | Stop watching a word. **Built** | Moderators |
| GET / POST | `/communities/{slug}/mod/members/{user}` | Member lookup, sanctions | Moderators |
| POST | `/appeals` | `{ actionId, statement (10–1000) }`. Once per decision, within 30 days; banned people can still appeal. Moderation notices carry `actionId`, `canAppeal`, `appealUntil`, `about` (post or user), `removedPhotos` and `appeal { status, message }`. **Built** | Affected user |
| GET | `/communities/{slug}/mod/appeals?status=open\|decided` | Appeals, oldest first. Never lists your own. **Built** | Moderators |
| GET | `/mod/appeals/{id}` | Appeal with the original decision and voice; `canDecide` is false for the moderator who decided. **Built** | Moderators |
| POST | `/mod/appeals/{id}/decision` | `{ decision: upheld\|overturned, userMessage?, note? }`. Must be a different moderator. Overturning restores the voice or removed profile photos and cancels the strike, suspension or ban (`sanctions.revoked_at`); the person gets an `appeal` notification. **Built** | Moderators |
| GET / PATCH | `/communities/{slug}/settings` | Verifiers, rules, theme | Community admins |

**Web page for moderators** ([ADR-0019](adr/0019-web-page-for-moderators.md)), outside `/v1`. Every request sends `x-voiceap-web: 1`; its cookie works only on the moderator endpoints above.

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/moderate` | The page. **Built** |
| POST | `/moderate/session` | `{ email, password }` → `202 { ticket, sentTo, expiresAt }` and an emailed code, or `201` signed in on a trusted computer. `403` for anyone who isn't a moderator. Counts towards the limit on wrong passwords; 5 unused codes an hour, 10 a day. **Built** |
| POST | `/moderate/session/code` | `{ ticket, code, trust? }` → sets the cookie and returns `{ handle, displayName, communities, expiresAt, trusted }`. `422 code_invalid`, `410 code_expired`. **Built** |
| GET / DELETE | `/moderate/session` | Who is signed in / sign out (`?forget=true` also stops trusting this computer). **Built** |
| GET | `/v1/me/moderator-code` | In the app: whether this phone still needs a code, `{ needed, sendTo }`. Until it's confirmed, every `/mod/` endpoint answers `403 moderator_code_required`. **Built** |
| POST | `/v1/me/moderator-code` | Email the code → `202 { sentTo, expiresAt }`. Same limits as the web page. **Built** |
| POST | `/v1/me/moderator-code/confirm` | `{ code }` → `204`. `422 code_invalid`, `410 code_expired`. **Built** |

### 2.10 Account & privacy
| Method | Path | Description |
|--------|------|-------------|
| POST | `/me/export` | Request a data export (zip emailed/downloadable) |
| DELETE | `/me` | Delete account (30-day grace period) |

## 3. Example payloads

**Create a voice**
```http
POST /v1/communities/ug/posts
Idempotency-Key: 6f1c…
Content-Type: application/json

{
  "body": "Water has been off in Volta Hall since 6am. Anyone know what's going on? #VoltaHall",
  "media_ids": ["01939f2a-…"]
}
```
```json
{
  "data": {
    "id": "01939f2b-7c1e-7a3b-9c11-2b9d6c1e0f44",
    "community": { "slug": "ug", "short_name": "UG" },
    "author": {
      "id": "0193…",
      "handle": "ama_k",
      "display_name": "Ama K.",
      "avatar_url": "https://cdn.voiceap.app/a/…webp",
      "badges": [{ "type": "affiliation", "value": "student" }]
    },
    "kind": "original",
    "body": "Water has been off in Volta Hall since 6am. Anyone know what's going on? #VoltaHall",
    "entities": { "hashtags": [{ "tag": "VoltaHall", "start": 78, "end": 88 }], "mentions": [], "urls": [] },
    "media": [{ "id": "01939f2a-…", "kind": "image", "url": "…", "width": 1200, "height": 900, "blurhash": "LEHV6n…", "alt_text": null }],
    "counts": { "likes": 0, "replies": 0, "revoices": 0, "quotes": 0 },
    "viewer": { "liked": false, "revoiced": false, "bookmarked": false },
    "created_at": "2026-12-17T08:14:03Z"
  }
}
```

**Trends** (as built: hashtags only)
```json
{
  "data": {
    "trending": [
      { "rank": 1, "tag": "srcdebate", "display": "SRCDebate", "authors": 41, "posts": 63, "context": "Trending in UG" }
    ],
    "popular": [
      { "tag": "voltahall", "display": "VoltaHall", "authors": 12, "posts": 19 }
    ]
  }
}
```
`authors` and `posts` count the last hour for `trending` and the last 7 days for `popular`. `popular` (tags used by at least 2 people this week, minus anything trending) keeps Explore useful while volume is low. Phrase trends will add `kind` and `term`, and spaces will add the `"Trending in UG · Halls"` style context.

## 4. Error codes (selection)

| HTTP | `code` | Meaning |
|------|--------|---------|
| 401 | `unauthenticated` | Missing/expired token |
| 403 | `membership_required` | Not an active member of this community |
| 403 | `rules_not_accepted` | Must accept community rules first |
| 403 | `membership_expired` | Re-verification needed |
| 403 | `suspended` | User suspended in this community |
| 403 | `account_deleted` | Right password, but the account was deleted in the last 30 days; sign in with `restore: true` to bring it back |
| 404 | `not_found` | Or hidden from this viewer (don't reveal existence) |
| 409 | `email_already_verified` | This institutional email already verifies another account |
| 422 | `invalid_domain` | Email domain not accepted by this community |
| 422 | `code_invalid` / `code_expired` | OTP problems |
| 429 | `rate_limited` | Slow down |

## 5. Realtime (optional in MVP)

`wss://api.voiceap.app/v1/stream` after auth. Server → client events:
```json
{ "type": "notification.created", "data": { … } }
{ "type": "timeline.new_posts", "data": { "community": "ug", "count": 7 } }
{ "type": "trends.updated", "data": { "community": "ug" } }
```
