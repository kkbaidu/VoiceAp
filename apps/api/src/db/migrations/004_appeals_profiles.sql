-- Appeals (docs/08 §1.2: every action says how to appeal; a different moderator reviews it)
-- and editable profile details.

CREATE TABLE appeals (
  id             uuid PRIMARY KEY,
  action_id      uuid NOT NULL UNIQUE REFERENCES moderation_actions(id) ON DELETE CASCADE, -- one appeal per decision
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id   uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  statement      text NOT NULL CHECK (char_length(statement) BETWEEN 10 AND 1000),
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open','upheld','overturned')),
  reviewed_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewer_note  text,          -- internal
  user_message   text,          -- shown to the person who appealed
  created_at     timestamptz NOT NULL DEFAULT now(),
  decided_at     timestamptz
);
CREATE INDEX appeals_queue_idx ON appeals(community_id, status, created_at);

-- An overturned decision cancels its strike, suspension or ban but keeps the record.
ALTER TABLE sanctions ADD COLUMN revoked_at timestamptz;

ALTER TABLE notifications DROP CONSTRAINT notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN ('like','reply','follow','moderation','appeal'));
ALTER TABLE notifications DROP CONSTRAINT notifications_actor_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_actor_check CHECK ((type IN ('moderation','appeal')) = (actor_id IS NULL));

-- Profile details (PRD §3.1: optional programme / hall / year).
ALTER TABLE profiles ADD COLUMN programme text CHECK (char_length(programme) BETWEEN 1 AND 60);
ALTER TABLE profiles ADD COLUMN hall text CHECK (char_length(hall) BETWEEN 1 AND 40);
ALTER TABLE profiles ADD COLUMN year smallint CHECK (year BETWEEN 1 AND 8);
ALTER TABLE profiles ADD CONSTRAINT profiles_bio_length CHECK (char_length(bio) <= 160);
