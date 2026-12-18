-- Photos on voices, avatars and banners (PRD §3.1, ADR-0011).
CREATE TABLE media (
  id           uuid PRIMARY KEY,
  uploader_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose      text NOT NULL CHECK (purpose IN ('post','avatar','banner')),
  key          text NOT NULL UNIQUE,   -- random, unguessable; names the files and the URL
  width        int  NOT NULL,
  height       int  NOT NULL,
  alt_text     text CHECK (char_length(alt_text) <= 420),
  attached_at  timestamptz,            -- NULL until used; unused uploads are swept after a day
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX media_uploader_idx ON media(uploader_id, created_at DESC);
CREATE INDEX media_unused_idx ON media(created_at) WHERE attached_at IS NULL;

CREATE TABLE post_media (
  post_id   uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  media_id  uuid NOT NULL UNIQUE REFERENCES media(id) ON DELETE CASCADE,
  position  smallint NOT NULL CHECK (position BETWEEN 0 AND 3),
  PRIMARY KEY (post_id, position)
);

-- A voice may have no text if it has photos.
ALTER TABLE posts ADD COLUMN media_count smallint NOT NULL DEFAULT 0 CHECK (media_count BETWEEN 0 AND 4);
ALTER TABLE posts DROP CONSTRAINT posts_body_check;
ALTER TABLE posts ADD CONSTRAINT posts_body_check CHECK (
  CASE WHEN kind = 'revoice' THEN body = '' AND media_count = 0
       ELSE char_length(body) <= 280 AND (char_length(body) >= 1 OR media_count > 0) END);

ALTER TABLE profiles ADD COLUMN avatar_media_id uuid REFERENCES media(id) ON DELETE SET NULL;
ALTER TABLE profiles ADD COLUMN banner_media_id uuid REFERENCES media(id) ON DELETE SET NULL;
ALTER TABLE profiles ADD COLUMN banner_url text;
