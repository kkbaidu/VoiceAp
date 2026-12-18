-- Moderator tools in the app open only after a code sent to the moderator's community email (ADR-0022).
-- Set on the sign-in that entered the code, and carried over when that sign-in is renewed.
ALTER TABLE sessions ADD COLUMN mod_confirmed_at timestamptz;
