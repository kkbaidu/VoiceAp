-- Photos in use are checked for nudity and violence by an outside service (ADR-0024).
ALTER TABLE media ADD COLUMN scanned_at timestamptz;
ALTER TABLE media ADD COLUMN scan_after timestamptz NOT NULL DEFAULT '-infinity';   -- when to try (again)
ALTER TABLE media ADD COLUMN scan_attempts smallint NOT NULL DEFAULT 0;
CREATE INDEX media_to_scan_idx ON media (scan_after) WHERE scanned_at IS NULL AND attached_at IS NOT NULL;

-- "Violent or graphic", found by the scan or reported by people.
ALTER TABLE reports DROP CONSTRAINT reports_reason_check;
ALTER TABLE reports ADD CONSTRAINT reports_reason_check CHECK (reason IN ('harassment','hate','threat','sexual','child_safety','self_harm','privacy','spam','misinformation','impersonation','academic_fraud','other','graphic'));
