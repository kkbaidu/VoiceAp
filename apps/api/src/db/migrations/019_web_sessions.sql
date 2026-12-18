-- The web page for moderators signs in with a cookie (ADR-0019). For these sessions, refresh_token_hash is the hash of
-- the cookie. They only work on moderator endpoints and can't be exchanged for an app session.
ALTER TABLE sessions ADD COLUMN kind text NOT NULL DEFAULT 'app' CHECK (kind IN ('app', 'web'));
