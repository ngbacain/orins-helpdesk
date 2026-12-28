ALTER TABLE notifications ADD COLUMN approval_id uuid REFERENCES approval_steps;
-- statement-breakpoint
ALTER TABLE notifications ADD COLUMN approval_assignee_only boolean NOT NULL DEFAULT false;
-- statement-breakpoint
ALTER TABLE outbox ADD COLUMN failed_at timestamptz;
