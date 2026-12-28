CREATE TABLE areas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id text NOT NULL UNIQUE, name text NOT NULL
);
-- statement-breakpoint
CREATE TABLE outlets (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id text NOT NULL UNIQUE, area_id text NOT NULL REFERENCES areas(public_id) ON DELETE RESTRICT, name text NOT NULL
);
-- statement-breakpoint
CREATE TABLE departments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id text NOT NULL UNIQUE, name text NOT NULL
);
-- statement-breakpoint
CREATE TABLE teams (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id text NOT NULL UNIQUE, name text NOT NULL
);
-- statement-breakpoint
CREATE TABLE accounts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id text NOT NULL UNIQUE, email text UNIQUE NOT NULL, display_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('outlet','office','sa','agent','it_supervisor','management','admin')),
  outlet_id text REFERENCES outlets(public_id) ON DELETE RESTRICT, department_id text REFERENCES departments(public_id) ON DELETE RESTRICT,
  enabled boolean NOT NULL DEFAULT true,
  CHECK ((role = 'outlet') = (outlet_id IS NOT NULL)),
  CHECK ((role = 'office') = (department_id IS NOT NULL))
);
-- statement-breakpoint
CREATE TABLE area_members (
  area_id text REFERENCES areas(public_id) ON DELETE RESTRICT, account_id text REFERENCES accounts(public_id) ON DELETE RESTRICT,
  PRIMARY KEY (area_id, account_id)
);
-- statement-breakpoint
CREATE TABLE team_members (
  team_id text REFERENCES teams(public_id) ON DELETE RESTRICT, account_id text REFERENCES accounts(public_id) ON DELETE RESTRICT,
  PRIMARY KEY (team_id, account_id)
);
-- statement-breakpoint
CREATE TABLE outlet_identities (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id text NOT NULL UNIQUE, display_name text NOT NULL, pin_hash text NOT NULL, enabled boolean NOT NULL DEFAULT true
);
-- statement-breakpoint
CREATE TABLE outlet_roles (
  identity_id text REFERENCES outlet_identities(public_id) ON DELETE RESTRICT, outlet_id text REFERENCES outlets(public_id) ON DELETE RESTRICT,
  role text CHECK (role IN ('crew','so')),
  valid_from timestamptz, valid_until timestamptz,
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from),
  PRIMARY KEY (identity_id, outlet_id, role)
);
-- statement-breakpoint
CREATE TABLE sessions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash text NOT NULL UNIQUE, account_id text NOT NULL REFERENCES accounts(public_id) ON DELETE RESTRICT,
  crew_id text REFERENCES outlet_identities(public_id) ON DELETE RESTRICT, expires_at timestamptz NOT NULL
);
-- statement-breakpoint
CREATE TABLE so_verifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash text NOT NULL UNIQUE, session_hash text NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  identity_id text NOT NULL REFERENCES outlet_identities(public_id) ON DELETE RESTRICT, outlet_id text NOT NULL REFERENCES outlets(public_id) ON DELETE RESTRICT,
  ticket_id uuid NOT NULL, action text NOT NULL, ticket_version integer NOT NULL,
  expires_at timestamptz NOT NULL
);
-- statement-breakpoint
CREATE TABLE login_throttles (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope text NOT NULL UNIQUE, attempts integer NOT NULL CHECK (attempts > 0), expires_at timestamptz NOT NULL
);
-- statement-breakpoint
CREATE TABLE categories (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id text NOT NULL UNIQUE, name text NOT NULL, kind text NOT NULL CHECK (kind IN ('incident','request','void','menu_open','menu_close')),
  team_id text NOT NULL REFERENCES teams(public_id) ON DELETE RESTRICT, default_priority integer NOT NULL CHECK (default_priority BETWEEN 1 AND 4),
  photo_required boolean NOT NULL DEFAULT false, enabled boolean NOT NULL DEFAULT true,
  form_fields jsonb NOT NULL DEFAULT '[]',
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all','outlet','office')),
  CHECK (kind IN ('incident','request') OR audience = 'outlet')
);
-- statement-breakpoint
CREATE TABLE category_area_routes (
  category_id text REFERENCES categories(public_id) ON DELETE RESTRICT, area_id text REFERENCES areas(public_id) ON DELETE RESTRICT, team_id text NOT NULL REFERENCES teams(public_id) ON DELETE RESTRICT,
  PRIMARY KEY(category_id, area_id)
);
-- statement-breakpoint
CREATE TABLE settings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE, value jsonb NOT NULL
);
-- statement-breakpoint
CREATE TABLE approval_routes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  area_id text NOT NULL UNIQUE REFERENCES areas(public_id) ON DELETE RESTRICT,
  primary_id text NOT NULL REFERENCES accounts(public_id) ON DELETE RESTRICT, substitute_id text REFERENCES accounts(public_id) ON DELETE RESTRICT,
  escalation_id text REFERENCES accounts(public_id) ON DELETE RESTRICT,
  substitute_from timestamptz, substitute_until timestamptz,
  primary_unavailable boolean NOT NULL DEFAULT false,
  CHECK (primary_id IS DISTINCT FROM substitute_id),
  CHECK (substitute_until IS NULL OR substitute_from IS NULL OR substitute_until > substitute_from)
);
-- statement-breakpoint
CREATE TABLE ticket_numbers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  prefix text NOT NULL, month text NOT NULL, value integer NOT NULL CHECK (value > 0),
  UNIQUE (prefix, month)
);
-- statement-breakpoint
CREATE TABLE tickets (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id uuid NOT NULL UNIQUE, number text UNIQUE NOT NULL, account_id text NOT NULL REFERENCES accounts(public_id) ON DELETE RESTRICT,
  outlet_identity_id text REFERENCES outlet_identities(public_id) ON DELETE RESTRICT,
  outlet_id text REFERENCES outlets(public_id) ON DELETE RESTRICT, department_id text REFERENCES departments(public_id) ON DELETE RESTRICT,
  category_id text NOT NULL REFERENCES categories(public_id) ON DELETE RESTRICT, team_id text NOT NULL REFERENCES teams(public_id) ON DELETE RESTRICT,
  assignee_id text REFERENCES accounts(public_id) ON DELETE RESTRICT, title text NOT NULL, description text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('incident','request','void','menu_open','menu_close')),
  priority integer NOT NULL CHECK (priority BETWEEN 1 AND 4),
  impact text, urgency text, contact text, source text NOT NULL DEFAULT 'web',
  status text NOT NULL CHECK (status IN ('new','approval_pending','approval_rejected','assigned','processing','waiting_reporter','waiting_parts','waiting_vendor','needs_correction','rejected_it','resolved','closed','cancelled','reopened')),
  version integer NOT NULL DEFAULT 1, revision integer NOT NULL DEFAULT 1,
  solution text, happened_at timestamptz, first_response_at timestamptz, resolved_at timestamptz,
  closed_at timestamptz, close_due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(outlet_id, department_id) = 1),
  UNIQUE (public_id, outlet_id)
);
-- statement-breakpoint
ALTER TABLE so_verifications ADD FOREIGN KEY (ticket_id, outlet_id) REFERENCES tickets(public_id, outlet_id) ON DELETE RESTRICT;
-- statement-breakpoint
CREATE INDEX tickets_outlet_recent ON tickets (outlet_id, created_at DESC, public_id DESC);
-- statement-breakpoint
CREATE INDEX tickets_team_recent ON tickets (team_id, created_at DESC, public_id DESC);
-- statement-breakpoint
CREATE INDEX tickets_close_due ON tickets (close_due_at) WHERE status = 'resolved';
-- statement-breakpoint
CREATE TABLE ticket_drafts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id uuid NOT NULL UNIQUE, account_id text NOT NULL REFERENCES accounts(public_id) ON DELETE RESTRICT,
  actor_key text NOT NULL, outlet_id text REFERENCES outlets(public_id) ON DELETE RESTRICT,
  ticket_id uuid REFERENCES tickets(public_id) ON DELETE RESTRICT, ticket_version integer,
  expires_at timestamptz NOT NULL,
  CHECK ((ticket_id IS NULL) = (ticket_version IS NULL)),
  CHECK (ticket_id IS NULL OR outlet_id IS NOT NULL),
  FOREIGN KEY (ticket_id, outlet_id) REFERENCES tickets(public_id, outlet_id) ON DELETE RESTRICT
);
-- statement-breakpoint
CREATE TABLE attachments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id uuid NOT NULL UNIQUE, storage_key text UNIQUE NOT NULL, file_type text NOT NULL,
  bytes integer NOT NULL CHECK (bytes > 0), filename text NOT NULL,
  slot text NOT NULL CHECK (slot IN ('void','replacement','photo')),
  draft_id uuid REFERENCES ticket_drafts(public_id) ON DELETE RESTRICT, ticket_id uuid REFERENCES tickets(public_id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(draft_id, ticket_id) = 1),
  UNIQUE (ticket_id, public_id)
);
-- statement-breakpoint
CREATE TABLE ticket_revisions (
  ticket_id uuid REFERENCES tickets(public_id) ON DELETE RESTRICT, revision integer, submitted_by text NOT NULL,
  form jsonb NOT NULL, void_no text, replacement_no text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticket_id, revision)
);
-- statement-breakpoint
CREATE INDEX revision_void_no ON ticket_revisions (void_no);
-- statement-breakpoint
CREATE INDEX revision_replacement_no ON ticket_revisions (replacement_no);
-- statement-breakpoint
CREATE TABLE revision_evidence (
  ticket_id uuid, revision integer, attachment_id uuid,
  PRIMARY KEY (ticket_id, revision, attachment_id),
  FOREIGN KEY (ticket_id, revision) REFERENCES ticket_revisions ON DELETE RESTRICT,
  FOREIGN KEY (ticket_id, attachment_id) REFERENCES attachments(ticket_id, public_id) ON DELETE RESTRICT
);
-- statement-breakpoint
ALTER TABLE tickets ADD CONSTRAINT tickets_current_revision_fk
FOREIGN KEY (public_id, revision) REFERENCES ticket_revisions(ticket_id, revision)
ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
-- statement-breakpoint
CREATE TABLE approval_steps (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id uuid NOT NULL UNIQUE, ticket_id uuid NOT NULL, revision integer NOT NULL,
  assigned_to text REFERENCES accounts(public_id) ON DELETE RESTRICT, assigned_at timestamptz,
  escalation_to text REFERENCES accounts(public_id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('pending','approved','rejected','cancelled')),
  is_substitute boolean NOT NULL DEFAULT false, stage integer NOT NULL DEFAULT 0,
  due_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  delay_policy jsonb NOT NULL,
  UNIQUE (ticket_id, revision),
  UNIQUE (ticket_id, public_id),
  FOREIGN KEY (ticket_id, revision) REFERENCES ticket_revisions ON DELETE RESTRICT
);
-- statement-breakpoint
CREATE INDEX approval_due ON approval_steps (due_at) WHERE status = 'pending';
-- statement-breakpoint
CREATE TABLE comments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id uuid NOT NULL UNIQUE, ticket_id uuid NOT NULL REFERENCES tickets(public_id) ON DELETE RESTRICT,
  actor_key text NOT NULL, author text NOT NULL, body text NOT NULL, internal boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- statement-breakpoint
CREATE TABLE ticket_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id uuid NOT NULL UNIQUE, ticket_id uuid NOT NULL REFERENCES tickets(public_id) ON DELETE RESTRICT,
  actor_key text NOT NULL, event_type text NOT NULL, detail jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- statement-breakpoint
CREATE FUNCTION preserve_ticket_events() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'ticket_events is append-only'; END;
$$;
-- statement-breakpoint
CREATE TRIGGER ticket_events_append_only BEFORE UPDATE OR DELETE ON ticket_events
FOR EACH ROW EXECUTE FUNCTION preserve_ticket_events();
-- statement-breakpoint
CREATE TRIGGER ticket_events_reject_truncate BEFORE TRUNCATE ON ticket_events
FOR EACH STATEMENT EXECUTE FUNCTION preserve_ticket_events();
-- statement-breakpoint
CREATE TABLE idempotency_records (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope text NOT NULL, key text NOT NULL, fingerprint text NOT NULL, result jsonb,
  UNIQUE (scope, key)
);
-- statement-breakpoint
CREATE TABLE notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id uuid NOT NULL UNIQUE, account_id text NOT NULL REFERENCES accounts(public_id) ON DELETE RESTRICT,
  outlet_identity_id text REFERENCES outlet_identities(public_id) ON DELETE RESTRICT,
  ticket_id uuid NOT NULL REFERENCES tickets(public_id) ON DELETE RESTRICT, message text NOT NULL,
  read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
-- statement-breakpoint
CREATE TABLE outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  public_id uuid NOT NULL UNIQUE, notification_id uuid UNIQUE NOT NULL REFERENCES notifications(public_id) ON DELETE RESTRICT,
  attempts integer NOT NULL DEFAULT 0, due_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz, last_error text
);
-- statement-breakpoint
-- statement-breakpoint
ALTER TABLE sessions ADD COLUMN identity_role text NOT NULL DEFAULT 'crew' CHECK (identity_role IN ('crew','so'));
-- statement-breakpoint
ALTER TABLE notifications ADD COLUMN approval_id uuid;
-- statement-breakpoint
ALTER TABLE notifications ADD FOREIGN KEY (ticket_id, approval_id)
REFERENCES approval_steps(ticket_id, public_id) ON DELETE RESTRICT;
-- statement-breakpoint
ALTER TABLE notifications ADD COLUMN approval_assignee_only boolean NOT NULL DEFAULT false;
-- statement-breakpoint
ALTER TABLE outbox ADD COLUMN failed_at timestamptz;
-- statement-breakpoint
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
-- statement-breakpoint
CREATE INDEX outlets_by_area ON outlets (area_id);
-- statement-breakpoint
CREATE INDEX accounts_by_outlet ON accounts (outlet_id);
-- statement-breakpoint
CREATE INDEX accounts_by_department ON accounts (department_id);
-- statement-breakpoint
CREATE INDEX area_members_by_account ON area_members (account_id, area_id);
-- statement-breakpoint
CREATE INDEX team_members_by_account ON team_members (account_id, team_id);
-- statement-breakpoint
CREATE INDEX outlet_roles_by_outlet ON outlet_roles (outlet_id, role, identity_id);
-- statement-breakpoint
CREATE INDEX sessions_by_account ON sessions (account_id);
-- statement-breakpoint
CREATE INDEX sessions_by_identity ON sessions (crew_id);
-- statement-breakpoint
CREATE INDEX so_verifications_by_session ON so_verifications (session_hash);
-- statement-breakpoint
CREATE INDEX so_verifications_by_identity ON so_verifications (identity_id);
-- statement-breakpoint
CREATE INDEX so_verifications_by_outlet ON so_verifications (outlet_id);
-- statement-breakpoint
CREATE INDEX so_verifications_by_ticket ON so_verifications (ticket_id, outlet_id);
-- statement-breakpoint
CREATE INDEX categories_by_team ON categories (team_id);
-- statement-breakpoint
CREATE INDEX categories_by_audience ON categories (audience, name) WHERE enabled;
-- statement-breakpoint
CREATE INDEX category_routes_by_area ON category_area_routes (area_id);
-- statement-breakpoint
CREATE INDEX category_routes_by_team ON category_area_routes (team_id);
-- statement-breakpoint
CREATE INDEX approval_routes_by_primary ON approval_routes (primary_id);
-- statement-breakpoint
CREATE INDEX approval_routes_by_substitute ON approval_routes (substitute_id);
-- statement-breakpoint
CREATE INDEX approval_routes_by_escalation ON approval_routes (escalation_id);
-- statement-breakpoint
CREATE INDEX tickets_account_recent ON tickets (account_id, created_at DESC, public_id DESC);
-- statement-breakpoint
CREATE INDEX tickets_department_recent ON tickets (department_id, created_at DESC, public_id DESC);
-- statement-breakpoint
CREATE INDEX tickets_status_recent ON tickets (status, created_at DESC, public_id DESC);
-- statement-breakpoint
CREATE INDEX tickets_by_identity ON tickets (outlet_identity_id);
-- statement-breakpoint
CREATE INDEX tickets_by_category ON tickets (category_id);
-- statement-breakpoint
CREATE INDEX tickets_by_assignee ON tickets (assignee_id);
-- statement-breakpoint
CREATE INDEX drafts_by_account ON ticket_drafts (account_id);
-- statement-breakpoint
CREATE INDEX drafts_by_ticket ON ticket_drafts (ticket_id, outlet_id);
-- statement-breakpoint
CREATE INDEX drafts_by_outlet ON ticket_drafts (outlet_id);
-- statement-breakpoint
CREATE INDEX drafts_by_expiry ON ticket_drafts (expires_at);
-- statement-breakpoint
CREATE INDEX attachments_by_draft ON attachments (draft_id);
-- statement-breakpoint
CREATE INDEX revision_evidence_by_attachment ON revision_evidence (ticket_id, attachment_id);
-- statement-breakpoint
CREATE INDEX approval_steps_by_assignee ON approval_steps (assigned_to, status);
-- statement-breakpoint
CREATE INDEX approval_steps_by_escalation ON approval_steps (escalation_to);
-- statement-breakpoint
CREATE INDEX comments_by_ticket ON comments (ticket_id, created_at);
-- statement-breakpoint
CREATE INDEX events_by_ticket ON ticket_events (ticket_id, created_at);
-- statement-breakpoint
CREATE INDEX notifications_inbox ON notifications (account_id, outlet_identity_id, created_at DESC);
-- statement-breakpoint
CREATE INDEX notifications_by_identity ON notifications (outlet_identity_id);
-- statement-breakpoint
CREATE INDEX notifications_by_approval ON notifications (ticket_id, approval_id);
-- statement-breakpoint
CREATE INDEX outbox_pending_due ON outbox (due_at) WHERE sent_at IS NULL AND failed_at IS NULL;
