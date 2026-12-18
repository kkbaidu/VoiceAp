-- Erasing deleted voices for good after 30 days, and downloading your own data (docs/04 §7).

CREATE INDEX posts_deleted_idx ON posts(deleted_at) WHERE deleted_at IS NOT NULL;
-- Erasing a voice looks for everything that points at it. Without these, each one reads whole tables.
CREATE INDEX posts_reply_to_idx ON posts(reply_to_id, id) WHERE reply_to_id IS NOT NULL;
CREATE INDEX posts_revoice_of_idx ON posts(revoice_of_id) WHERE revoice_of_id IS NOT NULL;
CREATE INDEX likes_post_idx ON likes(post_id);
CREATE INDEX bookmarks_post_idx ON bookmarks(post_id);
CREATE INDEX moderation_cases_target_idx ON moderation_cases(target_id);

-- Permission to download, given after the password check. The file itself is made while it downloads and never kept.
CREATE TABLE data_exports (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX data_exports_user_idx ON data_exports(user_id, created_at);
