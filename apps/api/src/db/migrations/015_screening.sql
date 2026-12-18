-- Checking new voices automatically, so moderators don't depend on someone reporting (docs/08 §2.2, ADR-0016).

-- What a check found. It opens (or joins) the voice's moderation case; it never hides the voice or punishes anyone.
CREATE TABLE screening_flags (
  case_id     uuid NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  reason      text NOT NULL,
  matched     text,                    -- the words that matched; cleared when the voice is erased
  created_at  timestamptz NOT NULL,
  PRIMARY KEY (case_id, reason)
);

-- Words a community's own moderators want to hear about, on top of the built-in phrases.
CREATE TABLE screening_terms (
  id            uuid PRIMARY KEY,
  community_id  uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  phrase        text NOT NULL CHECK (char_length(phrase) BETWEEN 1 AND 50),
  key           text NOT NULL,         -- the phrase as it's compared: no capitals, accents or punctuation
  reason        text NOT NULL,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL,
  UNIQUE (community_id, key)
);
