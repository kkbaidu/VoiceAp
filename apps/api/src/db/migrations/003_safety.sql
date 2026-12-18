-- Safety: user tools (block, mute, muted words), reports, moderation and audit (docs/08, docs/04 §4).

-- ── User tools ──────────────────────────────────────────────────────────────
CREATE TABLE blocks (
  blocker_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX blocks_blocked_idx ON blocks(blocked_id);

CREATE TABLE mutes (
  muter_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  muted_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz,
  PRIMARY KEY (muter_id, muted_id),
  CHECK (muter_id <> muted_id)
);

CREATE TABLE muted_words (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phrase      citext NOT NULL CHECK (char_length(phrase) BETWEEN 1 AND 50),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz,
  UNIQUE (user_id, phrase)
);

-- ── Reports and moderation ──────────────────────────────────────────────────
-- One open case per reported post or person; every report joins it.
CREATE TABLE moderation_cases (
  id            uuid PRIMARY KEY,
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  target_type   text NOT NULL CHECK (target_type IN ('post','user')),
  target_id     uuid NOT NULL,
  target_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- the author / reported person
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  severity      int NOT NULL CHECK (severity BETWEEN 1 AND 5),
  report_count  int NOT NULL DEFAULT 0,
  auto_hidden   boolean NOT NULL DEFAULT false,
  opened_at     timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz,
  resolved_by   uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX moderation_cases_one_open ON moderation_cases(community_id, target_type, target_id) WHERE status = 'open';
CREATE INDEX moderation_cases_queue_idx ON moderation_cases(community_id, status, severity DESC, opened_at);

CREATE TABLE reports (
  id            uuid PRIMARY KEY,
  reporter_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  case_id       uuid NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  target_type   text NOT NULL CHECK (target_type IN ('post','user')),
  target_id     uuid NOT NULL,
  reason        text NOT NULL CHECK (reason IN ('harassment','hate','threat','sexual','child_safety','self_harm','privacy','spam','misinformation','impersonation','academic_fraud','other')),
  details       text CHECK (char_length(details) <= 500),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, reporter_id)
);
CREATE INDEX reports_reporter_idx ON reports(reporter_id, created_at);

CREATE TABLE moderation_actions (
  id              uuid PRIMARY KEY,
  case_id         uuid NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  moderator_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  action          text NOT NULL CHECK (action IN ('no_action','remove','warn','suspend','ban')),
  rule_id         uuid REFERENCES community_rules(id) ON DELETE SET NULL,
  note            text,          -- internal, moderators only
  user_message    text,          -- shown to the author
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Strikes and penalties. Warnings are strikes; strikes expire after 6 months (docs/08 §1.2).
CREATE TABLE sanctions (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id  uuid REFERENCES communities(id) ON DELETE CASCADE, -- null = platform-wide
  action_id     uuid REFERENCES moderation_actions(id) ON DELETE SET NULL,
  kind          text NOT NULL CHECK (kind IN ('warning','suspension','ban')),
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz
);
CREATE INDEX sanctions_user_idx ON sanctions(user_id, community_id, kind);

CREATE TABLE audit_log (
  id           bigserial PRIMARY KEY,
  actor_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  action       text NOT NULL,
  entity_type  text NOT NULL,
  entity_id    uuid,
  before       jsonb,
  after        jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_entity_idx ON audit_log(entity_type, entity_id);

-- ── Notices about moderation decisions arrive as notifications without an actor ─
ALTER TABLE notifications ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE notifications DROP CONSTRAINT notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN ('like','reply','follow','moderation'));
ALTER TABLE notifications ADD COLUMN action_id uuid REFERENCES moderation_actions(id) ON DELETE CASCADE;
ALTER TABLE notifications ADD CONSTRAINT notifications_actor_check CHECK ((type = 'moderation') = (actor_id IS NULL));

CREATE INDEX follows_follower_time_idx ON follows(follower_id, created_at);
CREATE INDEX posts_author_time_idx ON posts(author_id, created_at);
