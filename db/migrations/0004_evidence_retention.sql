ALTER TABLE tickets ADD COLUMN terminal_at timestamptz;
-- statement-breakpoint
ALTER TABLE tickets ADD COLUMN evidence_hold boolean NOT NULL DEFAULT false;
-- statement-breakpoint
UPDATE tickets SET terminal_at=coalesce(closed_at,updated_at)
WHERE status IN ('approval_rejected','rejected_it','cancelled','closed');
-- statement-breakpoint
ALTER TABLE attachments ADD COLUMN purged_at timestamptz;
-- statement-breakpoint
CREATE INDEX ticket_evidence_retention_due ON tickets (terminal_at)
WHERE terminal_at IS NOT NULL AND NOT evidence_hold;
