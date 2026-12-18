-- Search (PRD §3.1, docs/07 §3): full-text on voices, trigrams on handles and names.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Queries must use the same expression, to_tsvector('english', body), to hit this index.
CREATE INDEX posts_search_idx ON posts USING gin (to_tsvector('english', body))
  WHERE deleted_at IS NULL AND moderation_state = 'visible' AND kind <> 'revoice';

CREATE INDEX profiles_handle_trgm_idx ON profiles USING gin ((handle::text) gin_trgm_ops);
CREATE INDEX profiles_name_trgm_idx ON profiles USING gin (display_name gin_trgm_ops);
CREATE INDEX hashtags_tag_trgm_idx ON hashtags USING gin ((tag::text) gin_trgm_ops);
