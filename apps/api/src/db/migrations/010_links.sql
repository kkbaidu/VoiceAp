-- Link previews (PRD §3.1). One row per address, shared by every voice that links to it.
CREATE TABLE links (
  id           uuid PRIMARY KEY,
  url          text NOT NULL UNIQUE,
  host         text NOT NULL,           -- where the link really ends up, after redirects
  title        text,                    -- NULL until fetched, or when the page has nothing to show
  description  text,
  image_key    text UNIQUE,             -- our own copy of the picture, so readers never contact the site
  fetch_after  timestamptz,             -- when to fetch next; NULL = nothing to do
  attempts     smallint NOT NULL DEFAULT 0,
  fetched_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX links_due_idx ON links(fetch_after) WHERE fetch_after IS NOT NULL;

ALTER TABLE posts ADD COLUMN link_id uuid REFERENCES links(id) ON DELETE SET NULL;
CREATE INDEX posts_link_idx ON posts(link_id) WHERE link_id IS NOT NULL;
