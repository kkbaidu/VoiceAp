-- Revoices, quote revoices, bookmarks and @mentions (PRD §3.1, docs/04).

-- A revoice is a post row with kind 'revoice' and an empty body, so it flows through
-- timelines like any post. A quote is a normal post that points at another one.
ALTER TABLE posts DROP CONSTRAINT posts_kind_check;
ALTER TABLE posts ADD CONSTRAINT posts_kind_check CHECK (kind IN ('original','reply','revoice','quote'));
ALTER TABLE posts DROP CONSTRAINT posts_body_check;
ALTER TABLE posts ADD CONSTRAINT posts_body_check CHECK (
  CASE WHEN kind = 'revoice' THEN body = '' ELSE char_length(body) BETWEEN 1 AND 280 END);
ALTER TABLE posts ADD COLUMN revoice_of_id uuid REFERENCES posts(id) ON DELETE CASCADE;
ALTER TABLE posts ADD COLUMN quote_of_id uuid REFERENCES posts(id) ON DELETE SET NULL;
ALTER TABLE posts ADD COLUMN revoice_count int NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN quote_count int NOT NULL DEFAULT 0;
ALTER TABLE posts ADD CONSTRAINT posts_revoice_shape CHECK ((kind = 'revoice') = (revoice_of_id IS NOT NULL));
ALTER TABLE posts ADD CONSTRAINT posts_quote_shape CHECK (kind = 'quote' OR quote_of_id IS NULL);
-- One live revoice per person per voice.
CREATE UNIQUE INDEX posts_one_revoice ON posts(author_id, revoice_of_id) WHERE kind = 'revoice' AND deleted_at IS NULL;
CREATE INDEX posts_quotes_idx ON posts(quote_of_id, id DESC) WHERE quote_of_id IS NOT NULL;

CREATE TABLE bookmarks (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id     uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX bookmarks_user_time_idx ON bookmarks(user_id, created_at DESC, post_id DESC);

-- Only people who are members of the voice's community are recorded (and notified).
CREATE TABLE mentions (
  post_id            uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  mentioned_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, mentioned_user_id)
);
CREATE INDEX mentions_user_idx ON mentions(mentioned_user_id, post_id DESC);

ALTER TABLE notifications DROP CONSTRAINT notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('like','reply','follow','revoice','quote','mention','moderation','appeal'));
