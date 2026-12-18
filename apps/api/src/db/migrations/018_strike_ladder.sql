-- A suggested penalty for each decision (docs/08 §1.2, ADR-0018).
ALTER TABLE community_rules ADD COLUMN ban_at_once boolean NOT NULL DEFAULT false; -- breaking it skips the ladder
UPDATE community_rules r SET ban_at_once = true FROM communities c WHERE c.id = r.community_id AND c.slug = 'ug' AND r.position = 5;

-- What the ladder suggested when the moderator decided, to see how often they choose something else.
ALTER TABLE moderation_actions ADD COLUMN suggested_action text CHECK (suggested_action IN ('warn','suspend','ban'));
ALTER TABLE moderation_actions ADD COLUMN suggested_hours int;
