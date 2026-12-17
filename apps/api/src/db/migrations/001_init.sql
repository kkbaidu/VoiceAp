-- VoiceAp initial schema (MVP slice). See docs/04-data-model.md for the full design.
CREATE EXTENSION IF NOT EXISTS citext;

-- ── Identity ────────────────────────────────────────────────────────────────
CREATE TABLE users (
  id             uuid PRIMARY KEY,
  login_email    citext UNIQUE NOT NULL,
  password_hash  text NOT NULL,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at     timestamptz
);

CREATE TABLE profiles (
  user_id         uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  handle          citext UNIQUE NOT NULL,
  display_name    text NOT NULL,
  bio             text NOT NULL DEFAULT '',
  avatar_url      text,
  follower_count  int NOT NULL DEFAULT 0,
  following_count int NOT NULL DEFAULT 0
);

CREATE TABLE sessions (
  id                  uuid PRIMARY KEY,
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash  text UNIQUE NOT NULL,
  user_agent          text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL,
  revoked_at          timestamptz
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

-- One institutional email verifies exactly one account (the main defence against duplicates).
CREATE TABLE user_emails (
  id                uuid PRIMARY KEY,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email             citext UNIQUE NOT NULL,
  domain            citext NOT NULL,
  verified_at       timestamptz,
  last_verified_at  timestamptz
);

-- ── Communities ─────────────────────────────────────────────────────────────
CREATE TABLE communities (
  id          uuid PRIMARY KEY,
  slug        citext UNIQUE NOT NULL,
  name        text NOT NULL,
  short_name  text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('university','company','association','town')),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','pilot','archived')),
  theme       jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE community_domains (
  id                     uuid PRIMARY KEY,
  community_id           uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  domain                 citext UNIQUE NOT NULL,
  default_affiliation    text NOT NULL CHECK (default_affiliation IN ('student','staff','alumni','guest')),
  membership_valid_days  int NOT NULL DEFAULT 365
);

CREATE TABLE community_rules (
  id            uuid PRIMARY KEY,
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  position      int NOT NULL,
  title         text NOT NULL,
  body          text NOT NULL,
  UNIQUE (community_id, position)
);

CREATE TABLE memberships (
  id                     uuid PRIMARY KEY,
  user_id                uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id           uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  role                   text NOT NULL DEFAULT 'member' CHECK (role IN ('member','moderator','admin')),
  affiliation            text NOT NULL CHECK (affiliation IN ('student','staff','alumni','guest')),
  status                 text NOT NULL CHECK (status IN ('pending','active','expired','suspended','banned','left')),
  verified_via_email_id  uuid REFERENCES user_emails(id) ON DELETE SET NULL,
  verified_method        text NOT NULL,
  verified_at            timestamptz NOT NULL,
  expires_at             timestamptz,
  rules_accepted_at      timestamptz,
  UNIQUE (user_id, community_id)
);
CREATE INDEX memberships_active_idx ON memberships(community_id, user_id) WHERE status = 'active';

CREATE TABLE verification_requests (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  method        text NOT NULL,
  email         citext NOT NULL,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired')),
  code_hash     text NOT NULL,
  attempts      int NOT NULL DEFAULT 0,
  expires_at    timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_requests_email_idx ON verification_requests(email, created_at);
CREATE INDEX verification_requests_user_idx ON verification_requests(user_id, created_at);

-- ── Content ─────────────────────────────────────────────────────────────────
CREATE TABLE posts (
  id                uuid PRIMARY KEY,               -- UUIDv7: sorts by creation time
  community_id      uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  author_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('original','reply')),
  reply_to_id       uuid REFERENCES posts(id) ON DELETE SET NULL,
  root_id           uuid REFERENCES posts(id) ON DELETE SET NULL,
  body              text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 280),
  moderation_state  text NOT NULL DEFAULT 'visible' CHECK (moderation_state IN ('visible','limited','hidden','removed')),
  like_count        int NOT NULL DEFAULT 0,
  reply_count       int NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);
CREATE INDEX posts_feed_idx ON posts(community_id, id DESC) WHERE deleted_at IS NULL AND moderation_state = 'visible';
CREATE INDEX posts_author_idx ON posts(author_id, id DESC);
CREATE INDEX posts_root_idx ON posts(root_id, id);

CREATE TABLE likes (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id     uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE hashtags (
  id            uuid PRIMARY KEY,
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  tag           citext NOT NULL,
  UNIQUE (community_id, tag)
);

CREATE TABLE post_hashtags (
  post_id     uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  hashtag_id  uuid NOT NULL REFERENCES hashtags(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, hashtag_id)
);

-- ── Social graph ────────────────────────────────────────────────────────────
CREATE TABLE follows (
  follower_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);
CREATE INDEX follows_followee_idx ON follows(followee_id);
