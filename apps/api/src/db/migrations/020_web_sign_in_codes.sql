-- Signing in to the web page for moderators takes a code sent to their verified community email (ADR-0020).
CREATE TABLE web_sign_ins (
  id           uuid PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ticket_hash  text UNIQUE NOT NULL, -- what the page holds between the password and the code
  code_hash    text NOT NULL,
  attempts     int NOT NULL DEFAULT 0,
  used_at      timestamptz,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL
);
CREATE INDEX web_sign_ins_user_idx ON web_sign_ins(user_id, created_at DESC);

-- Computers a moderator chose to trust, so they aren't asked for a code each time. The password is still needed.
CREATE TABLE web_trusted_devices (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text UNIQUE NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL
);
CREATE INDEX web_trusted_devices_user_idx ON web_trusted_devices(user_id);
