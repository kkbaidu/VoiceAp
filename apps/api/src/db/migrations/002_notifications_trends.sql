-- Notifications (docs/04 §3) and indexes for trends, hashtag feeds and profile feeds.

CREATE TABLE notifications (
  id            uuid PRIMARY KEY,
  recipient_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id  uuid REFERENCES communities(id) ON DELETE CASCADE,
  post_id       uuid REFERENCES posts(id) ON DELETE CASCADE,
  type          text NOT NULL CHECK (type IN ('like', 'reply', 'follow')),
  read_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (recipient_id <> actor_id)
);
CREATE INDEX notifications_recipient_idx ON notifications(recipient_id, id DESC);
CREATE INDEX notifications_unread_idx ON notifications(recipient_id) WHERE read_at IS NULL;
-- One like/follow notification per actor and target, so like-unlike-like doesn't spam.
CREATE UNIQUE INDEX notifications_like_once ON notifications(actor_id, post_id) WHERE type = 'like';
CREATE UNIQUE INDEX notifications_follow_once ON notifications(actor_id, recipient_id) WHERE type = 'follow';

-- Hashtag feed and trend counting: posts for a tag, newest first.
CREATE INDEX post_hashtags_tag_idx ON post_hashtags(hashtag_id, post_id DESC);
-- Trend windows scan recent posts per community by time.
CREATE INDEX posts_community_time_idx ON posts(community_id, created_at DESC);

-- How the tag was first written (e.g. "VoltaHall"); `tag` stays case-insensitive for matching.
ALTER TABLE hashtags ADD COLUMN display text;
