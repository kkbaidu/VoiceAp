-- Remind moderators of urgent cases nobody has decided, and show who is already looking (docs/08 §2, ADR-0017).
ALTER TABLE moderation_cases ADD COLUMN urgent_at timestamptz;      -- when it first became urgent, which can be after it opened
ALTER TABLE moderation_cases ADD COLUMN reminded_at timestamptz;
ALTER TABLE moderation_cases ADD COLUMN reminder_count int NOT NULL DEFAULT 0;
UPDATE moderation_cases SET urgent_at = opened_at WHERE severity >= 5;
CREATE INDEX moderation_cases_urgent_idx ON moderation_cases(urgent_at) WHERE status = 'open' AND urgent_at IS NOT NULL;

-- Moderators with a case open on their screen. The app refreshes it while they look; rows go when the case is decided.
CREATE TABLE case_viewers (
  case_id  uuid NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seen_at  timestamptz NOT NULL,
  PRIMARY KEY (case_id, user_id)
);
