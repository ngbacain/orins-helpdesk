CREATE TABLE areas (
  id text PRIMARY KEY, name text NOT NULL
);
-- statement-breakpoint
CREATE TABLE outlets (
  id text PRIMARY KEY, area_id text NOT NULL REFERENCES areas, name text NOT NULL
);
-- statement-breakpoint
CREATE TABLE departments (id text PRIMARY KEY, name text NOT NULL);
-- statement-breakpoint
CREATE TABLE teams (id text PRIMARY KEY, name text NOT NULL);
-- statement-breakpoint
CREATE TABLE accounts (
  id text PRIMARY KEY, email text UNIQUE NOT NULL, display_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('outlet','office','sa','agent','it_supervisor','management','admin')),
  outlet_id text REFERENCES outlets, department_id text REFERENCES departments,
  enabled boolean NOT NULL DEFAULT true,
  CHECK ((role = 'outlet') = (outlet_id IS NOT NULL)),
  CHECK ((role = 'office') = (department_id IS NOT NULL))
);
-- statement-breakpoint
CREATE TABLE area_members (
  area_id text REFERENCES areas, account_id text REFERENCES accounts,
  PRIMARY KEY (area_id, account_id)
);
-- statement-breakpoint
CREATE TABLE team_members (
  team_id text REFERENCES teams, account_id text REFERENCES accounts,
  PRIMARY KEY (team_id, account_id)
);
-- statement-breakpoint
CREATE TABLE outlet_identities (
  id text PRIMARY KEY, display_name text NOT NULL, pin_hash text NOT NULL, enabled boolean NOT NULL DEFAULT true
);
-- statement-breakpoint
CREATE TABLE outlet_roles (
  identity_id text REFERENCES outlet_identities, outlet_id text REFERENCES outlets,
  role text CHECK (role IN ('crew','so')),
  valid_from timestamptz, valid_until timestamptz,
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from),
  PRIMARY KEY (identity_id, outlet_id, role)
);
-- statement-breakpoint
CREATE TABLE sessions (
  token_hash text PRIMARY KEY, account_id text NOT NULL REFERENCES accounts,
  crew_id text REFERENCES outlet_identities, expires_at timestamptz NOT NULL
);
-- statement-breakpoint
CREATE TABLE so_verifications (
  token_hash text PRIMARY KEY, session_hash text NOT NULL REFERENCES sessions ON DELETE CASCADE,
  identity_id text NOT NULL REFERENCES outlet_identities, outlet_id text NOT NULL REFERENCES outlets,
  ticket_id uuid NOT NULL, action text NOT NULL, ticket_version integer NOT NULL,
  expires_at timestamptz NOT NULL
);
-- statement-breakpoint
CREATE TABLE login_throttles (
  scope text PRIMARY KEY, attempts integer NOT NULL CHECK (attempts > 0), expires_at timestamptz NOT NULL
);
-- statement-breakpoint
CREATE TABLE categories (
  id text PRIMARY KEY, name text NOT NULL, kind text NOT NULL CHECK (kind IN ('incident','request','void','menu_open','menu_close')),
  team_id text NOT NULL REFERENCES teams, default_priority integer NOT NULL CHECK (default_priority BETWEEN 1 AND 4),
  photo_required boolean NOT NULL DEFAULT false, enabled boolean NOT NULL DEFAULT true,
  form_fields jsonb NOT NULL DEFAULT '[]'
);
-- statement-breakpoint
CREATE TABLE category_area_routes (
  category_id text REFERENCES categories, area_id text REFERENCES areas, team_id text NOT NULL REFERENCES teams,
  PRIMARY KEY(category_id, area_id)
);
-- statement-breakpoint
CREATE TABLE settings (
  name text PRIMARY KEY, value jsonb NOT NULL
);
-- statement-breakpoint
CREATE TABLE approval_routes (
  area_id text PRIMARY KEY REFERENCES areas,
  primary_id text NOT NULL REFERENCES accounts, substitute_id text REFERENCES accounts,
  escalation_id text REFERENCES accounts,
  substitute_from timestamptz, substitute_until timestamptz,
  primary_unavailable boolean NOT NULL DEFAULT false,
  CHECK (primary_id IS DISTINCT FROM substitute_id),
  CHECK (substitute_until IS NULL OR substitute_from IS NULL OR substitute_until > substitute_from)
);
-- statement-breakpoint
CREATE TABLE ticket_numbers (
  prefix text NOT NULL, month text NOT NULL, value integer NOT NULL CHECK (value > 0),
  PRIMARY KEY(prefix, month)
);
-- statement-breakpoint
CREATE TABLE tickets (
  id uuid PRIMARY KEY, number text UNIQUE NOT NULL, account_id text NOT NULL REFERENCES accounts,
  outlet_identity_id text REFERENCES outlet_identities,
  outlet_id text REFERENCES outlets, department_id text REFERENCES departments,
  category_id text NOT NULL REFERENCES categories, team_id text NOT NULL REFERENCES teams,
  assignee_id text REFERENCES accounts, title text NOT NULL, description text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('incident','request','void','menu_open','menu_close')),
  priority integer NOT NULL CHECK (priority BETWEEN 1 AND 4),
  impact text, urgency text, contact text, source text NOT NULL DEFAULT 'web',
  status text NOT NULL CHECK (status IN ('new','approval_pending','approval_rejected','assigned','processing','waiting_reporter','waiting_parts','waiting_vendor','needs_correction','rejected_it','resolved','closed','cancelled','reopened')),
  version integer NOT NULL DEFAULT 1, revision integer NOT NULL DEFAULT 1,
  solution text, happened_at timestamptz, first_response_at timestamptz, resolved_at timestamptz,
  closed_at timestamptz, close_due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(outlet_id, department_id) = 1)
);
-- statement-breakpoint
ALTER TABLE so_verifications ADD FOREIGN KEY (ticket_id) REFERENCES tickets;
-- statement-breakpoint
CREATE INDEX tickets_outlet_recent ON tickets (outlet_id, created_at DESC, id DESC);
-- statement-breakpoint
CREATE INDEX tickets_team_recent ON tickets (team_id, created_at DESC, id DESC);
-- statement-breakpoint
CREATE INDEX tickets_close_due ON tickets (close_due_at) WHERE status = 'resolved';
-- statement-breakpoint
CREATE TABLE ticket_drafts (
  id uuid PRIMARY KEY, account_id text NOT NULL REFERENCES accounts,
  actor_key text NOT NULL, outlet_id text REFERENCES outlets,
  ticket_id uuid REFERENCES tickets, ticket_version integer,
  expires_at timestamptz NOT NULL,
  CHECK ((ticket_id IS NULL) = (ticket_version IS NULL))
);
-- statement-breakpoint
CREATE TABLE attachments (
  id uuid PRIMARY KEY, storage_key text UNIQUE NOT NULL, file_type text NOT NULL,
  bytes integer NOT NULL CHECK (bytes > 0), filename text NOT NULL,
  slot text NOT NULL CHECK (slot IN ('void','replacement','photo')),
  draft_id uuid REFERENCES ticket_drafts ON DELETE CASCADE, ticket_id uuid REFERENCES tickets,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(draft_id, ticket_id) = 1)
);
-- statement-breakpoint
CREATE TABLE ticket_revisions (
  ticket_id uuid REFERENCES tickets, revision integer, submitted_by text NOT NULL,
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
  ticket_id uuid, revision integer, attachment_id uuid REFERENCES attachments,
  PRIMARY KEY (ticket_id, revision, attachment_id),
  FOREIGN KEY (ticket_id, revision) REFERENCES ticket_revisions
);
-- statement-breakpoint
CREATE TABLE approval_steps (
  id uuid PRIMARY KEY, ticket_id uuid NOT NULL, revision integer NOT NULL,
  assigned_to text REFERENCES accounts, assigned_at timestamptz,
  escalation_to text REFERENCES accounts,
  status text NOT NULL CHECK (status IN ('pending','approved','rejected','cancelled')),
  is_substitute boolean NOT NULL DEFAULT false, stage integer NOT NULL DEFAULT 0,
  due_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  delay_policy jsonb NOT NULL,
  UNIQUE (ticket_id, revision),
  FOREIGN KEY (ticket_id, revision) REFERENCES ticket_revisions
);
-- statement-breakpoint
CREATE INDEX approval_due ON approval_steps (due_at) WHERE status = 'pending';
-- statement-breakpoint
CREATE TABLE comments (
  id uuid PRIMARY KEY, ticket_id uuid NOT NULL REFERENCES tickets,
  actor_key text NOT NULL, author text NOT NULL, body text NOT NULL, internal boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- statement-breakpoint
CREATE TABLE ticket_events (
  id uuid PRIMARY KEY, ticket_id uuid NOT NULL REFERENCES tickets,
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
CREATE TABLE idempotency_records (
  scope text NOT NULL, key text NOT NULL, fingerprint text NOT NULL, result jsonb,
  PRIMARY KEY(scope, key)
);
-- statement-breakpoint
CREATE TABLE notifications (
  id uuid PRIMARY KEY, account_id text NOT NULL REFERENCES accounts,
  outlet_identity_id text REFERENCES outlet_identities,
  ticket_id uuid NOT NULL REFERENCES tickets, message text NOT NULL,
  read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
-- statement-breakpoint
CREATE TABLE outbox (
  id uuid PRIMARY KEY, notification_id uuid UNIQUE NOT NULL REFERENCES notifications,
  attempts integer NOT NULL DEFAULT 0, due_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz, last_error text
);
-- statement-breakpoint
