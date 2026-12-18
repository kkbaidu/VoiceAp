-- Tell moderators as soon as an urgent case opens (docs/08 §2, ADR-0017).
ALTER TABLE notifications ADD COLUMN case_id uuid REFERENCES moderation_cases(id) ON DELETE CASCADE;
ALTER TABLE notifications DROP CONSTRAINT notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('like','reply','follow','revoice','quote','mention','moderation','appeal','case'));
ALTER TABLE notifications DROP CONSTRAINT notifications_actor_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_actor_check CHECK ((type IN ('moderation','appeal','case')) = (actor_id IS NULL));
ALTER TABLE notifications ADD CONSTRAINT notifications_case_check CHECK ((type = 'case') = (case_id IS NOT NULL));
-- One alert per moderator and case, however many people report it.
CREATE UNIQUE INDEX notifications_case_once ON notifications(case_id, recipient_id) WHERE type = 'case';
