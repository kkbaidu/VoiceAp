-- Photo files that must go (ADR-0023). Written in the same transaction that removes the database row, so a storage
-- outage or a crash can delay a deletion but never lose it. Filled by triggers, so no query can forget.
CREATE TABLE files_to_delete (
  key          text PRIMARY KEY,
  purpose      text NOT NULL CHECK (purpose IN ('post','avatar','banner','link')),
  -- Uploads being saved are listed here too, an hour ahead, and taken off once the photo is recorded.
  delete_after timestamptz NOT NULL DEFAULT '-infinity'
);
CREATE INDEX files_to_delete_due ON files_to_delete (delete_after);

CREATE FUNCTION queue_media_files() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO files_to_delete (key, purpose) VALUES (OLD.key, OLD.purpose)
  ON CONFLICT (key) DO UPDATE SET delete_after = '-infinity';
  RETURN NULL;
END $$;
CREATE TRIGGER media_files_gone AFTER DELETE ON media FOR EACH ROW EXECUTE FUNCTION queue_media_files();

CREATE FUNCTION queue_link_file() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO files_to_delete (key, purpose) VALUES (OLD.image_key, 'link')
  ON CONFLICT (key) DO UPDATE SET delete_after = '-infinity';
  RETURN NULL;
END $$;
CREATE TRIGGER link_file_gone AFTER DELETE ON links FOR EACH ROW WHEN (OLD.image_key IS NOT NULL) EXECUTE FUNCTION queue_link_file();
CREATE TRIGGER link_file_replaced AFTER UPDATE OF image_key ON links FOR EACH ROW
  WHEN (OLD.image_key IS NOT NULL AND OLD.image_key IS DISTINCT FROM NEW.image_key) EXECUTE FUNCTION queue_link_file();
