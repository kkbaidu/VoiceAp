-- Wrong passwords, to slow down guessing. Only keyed hashes of the email and network address are kept,
-- for about an hour or two. Rows exist for addresses without an account too, so the limit gives nothing away.
CREATE TABLE password_attempts (
  id          uuid PRIMARY KEY,
  email_hash  text NOT NULL,
  ip_hash     text NOT NULL,
  created_at  timestamptz NOT NULL
);
CREATE INDEX password_attempts_email_idx ON password_attempts(email_hash, created_at DESC);
CREATE INDEX password_attempts_ip_idx ON password_attempts(ip_hash, created_at DESC);
