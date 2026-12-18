-- Push notifications (docs/05 §2.8). `notifications` is the outbox: a worker sends rows where pushed_at is null.
ALTER TABLE notifications ADD COLUMN pushed_at timestamptz;
UPDATE notifications SET pushed_at = created_at; -- never push old activity
CREATE INDEX notifications_unpushed_idx ON notifications(id) WHERE pushed_at IS NULL;
CREATE INDEX notifications_post_type_idx ON notifications(post_id, type, created_at);

-- One row per phone. Tied to the login session, so signing out (or losing the session) stops its pushes.
CREATE TABLE devices (
  push_token  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  platform    text NOT NULL CHECK (platform IN ('ios','android')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX devices_user_idx ON devices(user_id);
CREATE INDEX devices_session_idx ON devices(session_id);

-- What to push. No row means every default below. Moderator notices are always sent.
CREATE TABLE notification_prefs (
  user_id   uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  replies   boolean NOT NULL DEFAULT true,
  mentions  boolean NOT NULL DEFAULT true,
  quotes    boolean NOT NULL DEFAULT true,
  revoices  boolean NOT NULL DEFAULT true,
  likes     boolean NOT NULL DEFAULT true,
  follows   boolean NOT NULL DEFAULT true,
  previews  boolean NOT NULL DEFAULT true  -- include the voice's text
);

-- Sent pushes whose delivery result we still have to collect, to find phones that removed the app.
CREATE TABLE push_receipts (
  id          text PRIMARY KEY,
  push_token  text NOT NULL,
  sent_at     timestamptz NOT NULL
);
CREATE INDEX push_receipts_sent_idx ON push_receipts(sent_at);
