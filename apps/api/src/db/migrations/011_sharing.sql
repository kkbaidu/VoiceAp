-- Sharing a voice outside the community by link (PRD US-08).
-- Voices posted before this were promised to members only, so they stay that way: the default is false.
ALTER TABLE posts ADD COLUMN shareable boolean NOT NULL DEFAULT false;
ALTER TABLE posts ADD COLUMN share_key text UNIQUE; -- random, unguessable; made the first time someone shares it

-- The author's switch for all their voices. Off also closes links already sent.
ALTER TABLE profiles ADD COLUMN allow_sharing boolean NOT NULL DEFAULT true;
