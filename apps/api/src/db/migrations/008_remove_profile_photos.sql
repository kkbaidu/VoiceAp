-- Moderators can remove a profile photo or banner (docs/08 §2.3).
-- What was removed, for notices and history. Stays after the photo itself is deleted.
ALTER TABLE moderation_actions ADD COLUMN removed_photos text[] NOT NULL DEFAULT '{}'
  CHECK (removed_photos <@ ARRAY['avatar','banner']);

-- The photos, kept privately until the appeal window closes so an appeal can be judged and the photo put back.
CREATE TABLE moderation_action_media (
  action_id  uuid NOT NULL REFERENCES moderation_actions(id) ON DELETE CASCADE,
  media_id   uuid NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  PRIMARY KEY (action_id, media_id)
);
CREATE INDEX moderation_action_media_media_idx ON moderation_action_media(media_id);
