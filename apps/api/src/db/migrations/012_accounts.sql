-- Forgotten passwords and deleting accounts (docs/04 §7).

-- One row per code asked for, whether or not the address has an account, so limits look the same for both.
-- Only a keyed hash of the address is kept.
CREATE TABLE password_resets (
  id          uuid PRIMARY KEY,
  email_hash  text NOT NULL,
  user_id     uuid REFERENCES users(id) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  attempts    smallint NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_resets_email_idx ON password_resets(email_hash, created_at DESC);

-- A ban or running suspension outlives the account: whoever verifies the same email again gets it back.
-- Otherwise deleting an account would be a way around a ban.
CREATE TABLE carried_sanctions (
  email_hash    text NOT NULL,
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('suspension','ban')),
  starts_at     timestamptz NOT NULL,
  ends_at       timestamptz,
  PRIMARY KEY (email_hash, community_id, kind)
);

-- A report stays with its case when the person who sent it deletes their account.
ALTER TABLE reports ALTER COLUMN reporter_id DROP NOT NULL;
ALTER TABLE reports DROP CONSTRAINT reports_reporter_id_fkey;
ALTER TABLE reports ADD CONSTRAINT reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX users_deleted_idx ON users(deleted_at) WHERE status = 'deleted';
