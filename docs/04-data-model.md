# 04 — Data Model & ER Diagrams

Database: **PostgreSQL**. IDs are **UUIDv7** (time-ordered, so they sort by creation time and index well) unless stated. All timestamps are `timestamptz` in UTC.

The model is split into four diagrams for readability. Field lists show the important columns only.

## 1. Identity, communities & verification

```mermaid
erDiagram
    USERS ||--o{ USER_EMAILS : "owns"
    USERS ||--o{ MEMBERSHIPS : "has"
    COMMUNITIES ||--o{ MEMBERSHIPS : "has"
    COMMUNITIES ||--o{ COMMUNITY_DOMAINS : "accepts"
    COMMUNITIES ||--o{ VERIFIERS : "configures"
    COMMUNITIES ||--o{ SPACES : "contains"
    COMMUNITIES ||--o{ COMMUNITY_RULES : "publishes"
    COMMUNITIES ||--o{ INVITE_CODES : "issues"
    USERS ||--o{ VERIFICATION_REQUESTS : "submits"
    COMMUNITIES ||--o{ VERIFICATION_REQUESTS : "receives"
    VERIFIERS ||--o{ VERIFICATION_REQUESTS : "used by"
    USERS ||--o{ SESSIONS : "signs in with"
    USERS ||--o{ DEVICES : "registers"
    USERS ||--|| PROFILES : "has"

    USERS {
        uuid id PK
        citext login_email UK "nullable if phone/Google"
        text phone_e164 UK "nullable"
        text password_hash "Argon2id, nullable for OAuth"
        text status "active | suspended | deleted"
        timestamptz created_at
        timestamptz deleted_at
    }
    PROFILES {
        uuid user_id PK, FK
        citext handle UK "e.g. ama_k"
        text display_name
        text bio
        text avatar_url
        text banner_url
        text programme "optional, 60 chars"
        text hall "optional, 40 chars"
        smallint year "optional, 1-8, shown as Level 100-800"
        int follower_count "denormalised"
        int following_count "denormalised"
    }
    USER_EMAILS {
        uuid id PK
        uuid user_id FK
        citext email UK
        text domain "st.ug.edu.gh"
        timestamptz verified_at
        timestamptz last_verified_at
    }
    COMMUNITIES {
        uuid id PK
        text slug UK "ug"
        text name "University of Ghana"
        text short_name "UG"
        text kind "university | company | association | town"
        text status "active | pilot | archived"
        text visibility "members_only | public_preview"
        jsonb theme "primary #2F4A75, accent #B79A64"
        timestamptz created_at
    }
    COMMUNITY_DOMAINS {
        uuid id PK
        uuid community_id FK
        citext domain UK "st.ug.edu.gh"
        text default_affiliation "student | staff"
        int membership_valid_days "e.g. 365"
    }
    VERIFIERS {
        uuid id PK
        uuid community_id FK
        text type "email_domain | invite_code | admin_approval | vouch | sso | roster"
        jsonb config
        bool enabled
    }
    MEMBERSHIPS {
        uuid id PK
        uuid user_id FK
        uuid community_id FK
        text role "member | moderator | admin"
        text affiliation "student | staff | alumni | guest"
        text status "pending | active | expired | suspended | banned | left"
        uuid verified_via_email_id FK "nullable"
        text verified_method
        timestamptz verified_at
        timestamptz expires_at
        timestamptz rules_accepted_at
    }
    VERIFICATION_REQUESTS {
        uuid id PK
        uuid user_id FK
        uuid community_id FK
        uuid verifier_id FK
        text status "pending | approved | rejected | expired"
        text code_hash "OTP, hashed"
        int attempts
        jsonb evidence "minimal, deleted after decision"
        uuid reviewed_by FK "nullable"
        timestamptz expires_at
        timestamptz created_at
    }
    INVITE_CODES {
        uuid id PK
        uuid community_id FK
        uuid created_by FK
        text code_hash
        int max_uses
        int uses
        timestamptz expires_at
    }
    SPACES {
        uuid id PK
        uuid community_id FK
        text slug "volta-hall"
        text name "Volta Hall"
        text kind "hall | college | department | club | general"
        bool restricted "true = needs extra verification"
    }
    COMMUNITY_RULES {
        uuid id PK
        uuid community_id FK
        int position
        text title
        text body
        int version
    }
    SESSIONS {
        uuid id PK
        uuid user_id FK
        text refresh_token_hash
        text user_agent
        inet ip
        timestamptz expires_at
        timestamptz revoked_at
    }
    DEVICES {
        uuid id PK
        uuid user_id FK
        text platform "ios | android | web"
        text push_token UK
        timestamptz last_seen_at
    }
```

**Key constraints**
- `UNIQUE (user_id, community_id)` on `memberships` — one membership per community.
- `UNIQUE (email)` on `user_emails` — **one UG email can verify only one account**. This is the main defence against fake/duplicate accounts.
- A partial index `WHERE status = 'active'` on memberships for fast permission checks.

## 2. Content: voices, engagement, hashtags

```mermaid
erDiagram
    USERS ||--o{ POSTS : "authors"
    COMMUNITIES ||--o{ POSTS : "contains"
    SPACES |o--o{ POSTS : "optionally in"
    POSTS |o--o{ POSTS : "reply_to / quote_of / revoice_of"
    POSTS ||--o{ POST_MEDIA : "attaches"
    MEDIA ||--o{ POST_MEDIA : "used in"
    USERS ||--o{ MEDIA : "uploads"
    POSTS ||--o{ LIKES : "receives"
    USERS ||--o{ LIKES : "gives"
    POSTS ||--o{ BOOKMARKS : "saved in"
    USERS ||--o{ BOOKMARKS : "saves"
    POSTS ||--o{ POST_HASHTAGS : "tagged with"
    HASHTAGS ||--o{ POST_HASHTAGS : "used in"
    COMMUNITIES ||--o{ HASHTAGS : "scopes"
    POSTS ||--o{ MENTIONS : "mentions"
    USERS ||--o{ MENTIONS : "is mentioned"
    POSTS ||--o| POLLS : "may have"
    POLLS ||--o{ POLL_OPTIONS : "has"
    POLL_OPTIONS ||--o{ POLL_VOTES : "gets"

    POSTS {
        uuid id PK "UUIDv7, time-ordered"
        uuid community_id FK
        uuid space_id FK "nullable"
        uuid author_id FK
        text kind "original | reply | revoice | quote"
        uuid reply_to_id FK "nullable"
        uuid root_id FK "thread root, nullable"
        uuid quote_of_id FK "nullable"
        uuid revoice_of_id FK "nullable"
        text body "<= 280 chars"
        text lang
        text visibility "community | followers | public(later)"
        text moderation_state "visible | limited | hidden | removed"
        int like_count
        int reply_count
        int revoice_count
        int quote_count
        int view_count
        timestamptz created_at
        timestamptz deleted_at
    }
    MEDIA {
        uuid id PK
        uuid uploader_id FK
        text kind "image | video(later)"
        text storage_key
        int width
        int height
        text alt_text
        text blurhash "placeholder while loading"
        text status "uploading | processing | ready | blocked"
        timestamptz created_at
    }
    POST_MEDIA {
        uuid post_id PK, FK
        uuid media_id PK, FK
        int position
    }
    LIKES {
        uuid user_id PK, FK
        uuid post_id PK, FK
        timestamptz created_at
    }
    BOOKMARKS {
        uuid user_id PK, FK
        uuid post_id PK, FK
        timestamptz created_at
    }
    HASHTAGS {
        uuid id PK
        uuid community_id FK
        citext tag "votingday"
        int total_uses
    }
    POST_HASHTAGS {
        uuid post_id PK, FK
        uuid hashtag_id PK, FK
    }
    MENTIONS {
        uuid post_id PK, FK
        uuid mentioned_user_id PK, FK
    }
    POLLS {
        uuid post_id PK, FK
        timestamptz closes_at
    }
    POLL_OPTIONS {
        uuid id PK
        uuid post_id FK
        text label
        int position
        int vote_count
    }
    POLL_VOTES {
        uuid option_id FK
        uuid post_id PK, FK
        uuid user_id PK, FK
    }
```

**Notes**
- **As built (migration 007):** `media` has `purpose` (post, avatar, banner), a random `key` that names the files and links, and `attached_at` (null until used); no `status` or `blurhash` yet, because processing happens during the upload. `posts.media_count` lets a voice have no text if it has photos. Profiles point at their photos with `avatar_media_id` and `banner_media_id`.
- **As built (migration 008):** `moderation_actions.removed_photos` records which profile photos a decision took down (`avatar`, `banner`); `moderation_action_media` links the decision to the photos while they are kept for appeal. An hourly job deletes them after that.
- **As built (migration 009):** `devices` is keyed by push token and linked to a login session; `notification_prefs` has one boolean column per kind plus `previews` (email digests and quiet hours are not built); `notifications.pushed_at` marks what the push worker has handled; `push_receipts` holds sent pushes for up to a day until Expo reports delivery.
- **As built (migration 010):** `links` has one row per web address (title, description, our copy of the picture, when to fetch next); `posts.link_id` points to the first link in a voice, when it has no photos and isn't a quote.
- **As built (migration 011):** `posts.shareable` is chosen by the author when posting (voices from before are members-only); `posts.share_key` is the random part of the public link, made on first share; `profiles.allow_sharing` is the author's switch for all their voices.
- **As built (migration 012):** `password_resets` has one row per code asked for (keyed hash of the address, hash of the code, wrong guesses), whether or not the address has an account. `carried_sanctions` keeps a ban or running suspension after an account is erased, as a keyed hash of the verified email. `reports.reporter_id` becomes null when the reporter's account is erased.
- **As built (migration 015):** `screening_flags` has one row per case and reason found by the automatic check; `matched` is cleared when the voice is erased. `screening_terms` is each community's own list of words to watch, with a `key` column holding the simplified form used for comparing.
- **As built (migration 016):** `notifications.case_id` links a `case` alert to its moderation case; a moderator gets one per case, and they're deleted when the case is decided.
- **As built (migration 017):** `moderation_cases.urgent_at` is when a case first reached severity 5; `reminded_at` and `reminder_count` track reminders. `case_viewers` holds which moderators have an open case on screen, and is cleared when it's decided.
- **As built (migration 018):** `community_rules.ban_at_once` marks rules that skip the strike ladder; `moderation_actions.suggested_action` and `suggested_hours` record what the ladder suggested.
- **As built (migration 019):** `sessions.kind` is `app` or `web`. Web sessions belong to the moderator page: `refresh_token_hash` is the hash of its cookie, they last 8 hours, and they only work on moderator endpoints.
- **As built (migration 020):** `web_sign_ins` holds the emailed codes for the moderator page (keyed hash, tries, expiry; deleted after a day). `web_trusted_devices` holds hashes for computers that skip the code for 30 days. A password reset clears both.
- **As built (migration 021):** `sessions.mod_confirmed_at` is when a moderator confirmed this phone with a code; null means moderator endpoints are locked. Renewing the session carries it over. The app's codes are in `web_sign_ins` too.
- **As built (migration 022):** `files_to_delete` lists photo files that must go. Triggers on `media` and `links` fill it when a row goes, so a new query can't forget; a job deletes the files and then the row.
- **As built (migration 023):** `media.scanned_at` is when a photo was checked for nudity and violence; `scan_after` and `scan_attempts` space out retries. What was found goes in `screening_flags`, like word matches. `reports.reason` gains `graphic`.
- **As built (migration 013):** `password_attempts` has one row per wrong password (keyed hashes of the email and the network address, and the time), whether or not the address has an account.
- **As built (migration 014):** `data_exports` is permission to download your data for 15 minutes after the password check. Indexes on everything that points at a voice, so erasing one is quick.
- **As built (migration 005):** `revoice_of_id` cascades on delete; `quote_of_id` is set to null if the quoted voice is ever hard-deleted (normally voices are soft-deleted and the quote shows "unavailable"). Mentions are stored only for members of the voice's community.
- A **revoice** is a row in `posts` with `kind='revoice'` and empty body, so it shows up in timelines naturally. `UNIQUE (author_id, revoice_of_id) WHERE kind='revoice'` stops double revoicing.
- Counters (`like_count`, etc.) are **denormalised** for fast reads, updated in the same transaction or by a worker; a nightly job reconciles drift.
- `deleted_at` = soft delete (keeps threads intact, shows "This voice was deleted"). A purge job hard-deletes content 30 days later, per the privacy policy (**built**, hourly).
- Indexes:
  - `posts (community_id, created_at DESC) WHERE deleted_at IS NULL AND moderation_state='visible'` — community feed.
  - `posts (author_id, created_at DESC)` — profile timeline.
  - `posts (root_id, created_at)` — thread view.
  - GIN index on `to_tsvector('english', body)` — search in MVP (built in migration 006, with trigram indexes on handles, display names and hashtags).

## 3. Social graph & notifications

```mermaid
erDiagram
    USERS ||--o{ FOLLOWS : "follower"
    USERS ||--o{ FOLLOWS : "followee"
    USERS ||--o{ BLOCKS : "blocker"
    USERS ||--o{ BLOCKS : "blocked"
    USERS ||--o{ MUTES : "muter"
    USERS ||--o{ MUTED_WORDS : "sets"
    USERS ||--o{ NOTIFICATIONS : "receives"
    USERS ||--o{ NOTIFICATIONS : "triggers (actor)"
    POSTS |o--o{ NOTIFICATIONS : "about"
    COMMUNITIES |o--o{ NOTIFICATIONS : "within"
    USERS ||--o| NOTIFICATION_PREFS : "configures"

    FOLLOWS {
        uuid follower_id PK, FK
        uuid followee_id PK, FK
        timestamptz created_at
    }
    BLOCKS {
        uuid blocker_id PK, FK
        uuid blocked_id PK, FK
        timestamptz created_at
    }
    MUTES {
        uuid muter_id PK, FK
        uuid muted_id PK, FK
        timestamptz expires_at
    }
    MUTED_WORDS {
        uuid id PK
        uuid user_id FK
        text phrase
        timestamptz expires_at
    }
    NOTIFICATIONS {
        uuid id PK
        uuid recipient_id FK
        uuid actor_id FK
        uuid community_id FK "nullable"
        uuid post_id FK "nullable"
        text type "like | reply | mention | revoice | quote | follow | mod_action | system"
        text group_key "to collapse '12 people liked your voice'"
        timestamptz read_at
        timestamptz created_at
    }
    NOTIFICATION_PREFS {
        uuid user_id PK, FK
        jsonb push "per type on/off"
        jsonb email "digest frequency"
        text quiet_hours "e.g. 23:00-06:00"
    }
```

**Design decision:** follows are **global** (you follow a person, not a person-in-a-community), but timelines are filtered by the active community. So if Ama is in UG and later in "Accra Tech Meetup", her UG followers see her UG posts in VoiceAp UG.

## 4. Moderation, trends & audit

```mermaid
erDiagram
    USERS ||--o{ REPORTS : "files"
    COMMUNITIES ||--o{ REPORTS : "scoped to"
    REPORTS }o--|| REPORT_TARGETS : "targets"
    REPORTS }o--o| MODERATION_CASES : "grouped into"
    MODERATION_CASES ||--o{ MODERATION_ACTIONS : "results in"
    USERS ||--o{ MODERATION_ACTIONS : "moderator"
    MODERATION_ACTIONS ||--o| APPEALS : "may be appealed"
    USERS ||--o{ SANCTIONS : "receives"
    COMMUNITIES ||--o{ SANCTIONS : "scoped to"
    COMMUNITIES ||--o{ TREND_SNAPSHOTS : "has"
    USERS ||--o{ AUDIT_LOG : "performs"

    REPORT_TARGETS {
        text target_type "post | user | media"
        uuid target_id
    }
    REPORTS {
        uuid id PK
        uuid reporter_id FK
        uuid community_id FK
        text target_type
        uuid target_id
        text reason "harassment | hate | threat | sexual | self_harm | spam | misinformation | privacy | impersonation | other"
        text details
        uuid case_id FK "nullable"
        timestamptz created_at
    }
    MODERATION_CASES {
        uuid id PK
        uuid community_id FK
        text target_type
        uuid target_id
        uuid target_user_id FK "author or reported person"
        text status "open | in_review | resolved"
        int severity "1-5, from reason + classifier"
        int report_count
        bool auto_hidden "hidden on a severity-5 report (ADR-0015)"
        uuid assigned_to FK
        timestamptz opened_at
        timestamptz resolved_at
    }
    MODERATION_ACTIONS {
        uuid id PK
        uuid case_id FK
        uuid moderator_id FK
        text action "no_action | label | limit | hide | remove | warn | suspend | ban | escalate"
        text rule_ref "which community rule"
        text note "internal"
        text user_message "shown to the author"
        timestamptz created_at
    }
    APPEALS {
        uuid id PK
        uuid action_id FK
        uuid user_id FK
        text statement
        uuid community_id FK
        text status "open | upheld | overturned"
        uuid reviewed_by FK "never the moderator who decided"
        text user_message "shown to the person"
        timestamptz decided_at
    }
    SANCTIONS {
        uuid id PK
        uuid user_id FK
        uuid community_id FK "null = platform-wide"
        text kind "warning | posting_limit | suspension | ban"
        timestamptz starts_at
        timestamptz ends_at
        timestamptz revoked_at "set when overturned on appeal"
    }
    TREND_SNAPSHOTS {
        uuid id PK
        uuid community_id FK
        uuid space_id FK "nullable"
        text term "#SRCElections or 'water'"
        text term_kind "hashtag | phrase | entity"
        real score
        int post_count
        int unique_authors
        int rank
        timestamptz window_end
    }
    AUDIT_LOG {
        bigint id PK
        uuid actor_id FK
        text action
        text entity_type
        uuid entity_id
        jsonb before
        jsonb after
        inet ip
        timestamptz created_at
    }
```

## 5. Direct messages (Phase 2)

```mermaid
erDiagram
    CONVERSATIONS ||--o{ CONVERSATION_MEMBERS : "has"
    USERS ||--o{ CONVERSATION_MEMBERS : "joins"
    CONVERSATIONS ||--o{ MESSAGES : "contains"
    USERS ||--o{ MESSAGES : "sends"

    CONVERSATIONS {
        uuid id PK
        uuid community_id FK "DMs only between members of a shared community"
        text kind "direct | group"
        timestamptz last_message_at
    }
    CONVERSATION_MEMBERS {
        uuid conversation_id PK, FK
        uuid user_id PK, FK
        timestamptz last_read_at
        bool accepted "message requests"
    }
    MESSAGES {
        uuid id PK
        uuid conversation_id FK
        uuid sender_id FK
        text body
        uuid media_id FK
        timestamptz created_at
        timestamptz deleted_at
    }
```

## 6. Redis keys (non-relational state)

| Key pattern | Type | Purpose | TTL |
|-------------|------|---------|-----|
| `tl:following:{user}:{community}` | List / sorted set of post IDs | Cached Following timeline (latest ~800) | 7 days since last read |
| `post:{id}` | Hash | Hydrated post cache | 1 h |
| `trend:{community}:{bucket}` | Sorted set term→count | 5-minute counting buckets | 48 h |
| `trend:authors:{community}:{term}:{bucket}` | HyperLogLog | Unique authors per term | 48 h |
| `trends:{community}` | JSON | Latest computed top trends | 10 min |
| `rl:{scope}:{id}` | Counter | Rate limiting | window |
| `otp:attempts:{email}` | Counter | OTP brute-force protection | 15 min |
| `bull:*` | — | Job queues | — |

## 7. Data retention

| Data | Retention |
|------|-----------|
| Deleted posts | Soft-deleted immediately, hard-deleted after 30 days (unless under a legal hold or active moderation case). **Built:** the hourly job erases the voice and its photos; it waits while a report on it is open, an appeal is open, or a decision about it can still be appealed. Other people's replies and quotes stay |
| Verification evidence (e.g. uploaded document) | Deleted within 7 days of the decision; only the outcome is kept |
| OTP codes | Hash only; expire in 10 min; purged after 24 h |
| Sessions | Until logout or 90 days inactivity |
| Audit log | 2 years |
| Closed accounts | **Built.** Hidden at once; signing in within 30 days restores everything. After that the account, voices, photos, likes, follows and verification are erased by the hourly job. Erasing waits while a report about the person, or an appeal of theirs, is open |
| Bans and suspensions of erased accounts | Keyed hash of the verified email, until the ban is applied to a new account or the suspension ends |
| Wrong-password records | Keyed hashes only; deleted by the hourly job once they are an hour old |
| Data downloads | The zip is made while it downloads and never stored; only when it was asked for is kept, for a day |
| Password reset codes | Hash only; expire in 10 min; purged after 24 h |
