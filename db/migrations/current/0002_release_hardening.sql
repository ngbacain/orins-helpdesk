ALTER TABLE notifications ADD COLUMN outlet_wide boolean NOT NULL DEFAULT false;
-- statement-breakpoint
CREATE TABLE outlet_notification_reads (
  notification_id uuid REFERENCES notifications(public_id) ON DELETE RESTRICT,
  identity_id text REFERENCES outlet_identities(public_id) ON DELETE RESTRICT,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, identity_id)
);
-- statement-breakpoint
CREATE INDEX outlet_notification_reads_identity ON outlet_notification_reads (identity_id);
-- statement-breakpoint
ALTER TABLE login_throttles ADD COLUMN blocked_until timestamptz;
-- statement-breakpoint
CREATE TABLE login_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email_digest text NOT NULL,
  client_ip text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('accepted','denied','throttled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- statement-breakpoint
CREATE INDEX login_audit_recent ON login_audit (created_at DESC);
-- statement-breakpoint
CREATE FUNCTION reject_login_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'login_audit is append-only'; END;
$$;
-- statement-breakpoint
CREATE TRIGGER login_audit_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON login_audit
FOR EACH STATEMENT EXECUTE FUNCTION reject_login_audit_change();
-- statement-breakpoint
ALTER TABLE outbox ADD COLUMN lease_token uuid, ADD COLUMN lease_until timestamptz;
-- statement-breakpoint
ALTER TABLE outlet_identities ADD COLUMN pin_change_required boolean NOT NULL DEFAULT false;
-- statement-breakpoint
UPDATE outlet_identities i SET pin_change_required=true WHERE EXISTS (
  SELECT 1 FROM outlet_roles r WHERE r.identity_id=i.public_id AND r.role='so'
);
-- statement-breakpoint
CREATE INDEX ticket_drafts_actor_expiry ON ticket_drafts (actor_key,expires_at);
