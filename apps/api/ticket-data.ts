import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { one, rows, type Executor } from '../../db/database.js';
import { approvalPolicy, exampleApprovalPolicy, type Slot, type Status, type TicketKind } from '../../packages/contracts.js';
import { actorKey, activeActor, internalActor, type Actor } from './auth.js';
import { digest } from './credentials.js';
import { ensure } from './errors.js';
import { isPos, needsApproval, type TicketForm } from './ticket-domain.js';
import { z } from 'zod';

export interface Ticket {
  id: string; number: string; account_id: string; outlet_identity_id: string | null; outlet_id: string | null;
  department_id: string | null; category_id: string; team_id: string; assignee_id: string | null;
  title: string; description: string; kind: TicketKind; priority: number; status: Status;
  version: number; revision: number; closed_at: Date | string | null; solution: string | null; created_at: Date | string;
}
export interface Category {
  id: string; kind: TicketKind; name: string; team_id: string; default_priority: number; photo_required: boolean;
  form_fields: { key: string; label: string; required: boolean }[];
  audience: 'all' | 'outlet' | 'office';
}
export interface FileRow {
  id: string; storage_key: string; slot: Slot; file_type: string; filename: string;
  draft_id: string | null; ticket_id: string | null;
  purged_at: Date | string | null;
}

export const ticketColumns = sql`t.public_id AS id,t.number,t.account_id,t.outlet_identity_id,t.outlet_id,t.department_id,
  t.category_id,t.team_id,t.assignee_id,t.title,t.description,t.kind,t.priority,t.status,t.version,t.revision,t.closed_at,
  t.solution,t.created_at,t.updated_at,t.happened_at,t.first_response_at,t.resolved_at,t.close_due_at,t.terminal_at,
  t.evidence_hold,t.impact,t.urgency,t.contact,t.source`;
export const reporterName = sql`coalesce(identity.display_name,reporter.display_name) AS reporter_name`;
export const reporterJoins = sql`JOIN accounts reporter ON reporter.public_id=t.account_id
  LEFT JOIN outlet_identities identity ON identity.public_id=t.outlet_identity_id`;
export const fileColumns = sql`public_id AS id,storage_key,slot,file_type,filename,draft_id,ticket_id,purged_at`;

export function ticketScope(actor: Actor, allowOutletSession = false) {
  if (actor.role === 'outlet') {
    if (!allowOutletSession) activeActor(actor);
    return sql`t.outlet_id=${actor.outlet_id}`;
  }
  if (actor.role === 'office') return sql`t.account_id=${actor.id} AND t.department_id IS NOT NULL`;
  if (actor.role === 'sa') return sql`EXISTS (SELECT 1 FROM outlets o JOIN area_members am ON am.area_id=o.area_id
      WHERE o.public_id=t.outlet_id AND am.account_id=${actor.id})`;
  if (internalActor(actor)) return sql`t.status NOT IN ('approval_pending','approval_rejected')
    AND EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id=t.team_id AND tm.account_id=${actor.id})`;
  return sql`TRUE`;
}

export async function getTicket(tx: Executor, actor: Actor, id: string, lock = false, so = false) {
  const ticket = await one<Ticket>(tx, sql`SELECT ${ticketColumns} FROM tickets t WHERE t.public_id=${id}::uuid
      AND ${ticketScope(actor, so)} ${lock ? sql`FOR UPDATE OF t` : sql``}`);
  ensure(ticket, 404, 'Tiket tidak ditemukan');
  return ticket;
}

export async function canSubmit(db: Executor, actor: Actor, requestedOutlet?: string) {
  activeActor(actor);
  if (actor.role === 'outlet') {
    ensure(!requestedOutlet || requestedOutlet === actor.outlet_id, 403, 'Outlet di luar cakupan');
    return { outlet: actor.outlet_id, department: null, area: (await one<{ area_id: string }>(db,
      sql`SELECT area_id FROM outlets WHERE public_id=${actor.outlet_id}`))?.area_id ?? null };
  }
  if (actor.role === 'office') {
    ensure(!requestedOutlet && actor.department_id, 403, 'Akun office memakai departemen sendiri');
    return { outlet: null, department: actor.department_id, area: null };
  }
  if (actor.role === 'sa') {
    ensure(requestedOutlet, 400, 'Pilih outlet');
    const outlet = await one<{ area_id: string }>(db, sql`SELECT area_id FROM outlets WHERE public_id=${requestedOutlet}`);
    ensure(outlet && actor.areas.includes(outlet.area_id), 403, 'Outlet di luar area tugas');
    return { outlet: requestedOutlet, department: null, area: outlet.area_id };
  }
  ensure(false, 403, 'Peran ini tidak dapat mengajukan tiket');
}

export function canCorrect(actor: Actor, ticket: Ticket) {
  activeActor(actor);
  return (actor.role === 'outlet' && actor.outlet_id === ticket.outlet_id)
    || actor.role === 'sa' || (actor.role === 'office' && ticket.account_id === actor.id);
}

export async function categoryFor(db: Executor, id: string, area: string | null, requireEnabled = true) {
  const category = await one<Category>(db, sql`SELECT c.public_id AS id,c.kind,c.name,c.default_priority,c.photo_required,c.form_fields,c.audience,
    coalesce(r.team_id,c.team_id) AS team_id FROM categories c LEFT JOIN category_area_routes r
    ON r.category_id=c.public_id AND r.area_id=${area} WHERE c.public_id=${id} AND (${!requireEnabled} OR c.enabled)`);
  ensure(category, 400, 'Kategori tidak tersedia');
  return category;
}

export function validateFields(category: Category, fields: Record<string, string>) {
  ensure(Object.keys(fields).every(key => category.form_fields.some(field => field.key === key)), 400, 'Field tambahan tidak dikenal');
  for (const field of category.form_fields) {
    if (field.required) ensure(fields[field.key], 400, `${field.label} wajib diisi`);
  }
}

export async function validateDraft(db: Executor, actor: Actor, draftId: string | undefined,
  target: { outlet: string | null; ticket?: Ticket }, attachments: string[]) {
  if (!draftId) {
    ensure(attachments.length === 0, 400, 'Bukti harus terikat pada draft unggahan');
    return [];
  }
  const draft = await one(db, sql`SELECT public_id FROM ticket_drafts WHERE public_id=${draftId}::uuid
    AND actor_key=${actorKey(actor)} AND outlet_id IS NOT DISTINCT FROM ${target.outlet}::text
    AND ticket_id IS NOT DISTINCT FROM ${target.ticket?.id ?? null}::uuid
    AND ticket_version IS NOT DISTINCT FROM ${target.ticket?.version ?? null}::integer
    AND expires_at>now() FOR UPDATE`);
  ensure(draft, 403, 'Draft tidak berlaku untuk tiket atau sesi ini');
  if (!attachments.length) return [];
  const files = await rows<FileRow>(db, sql`SELECT ${fileColumns} FROM attachments
    WHERE public_id IN (${sql.join(attachments.map(id => sql`${id}::uuid`), sql`,`)})
    AND purged_at IS NULL
    AND (draft_id=${draftId}::uuid OR (ticket_id=${target.ticket?.id ?? null}::uuid
      AND EXISTS (SELECT 1 FROM revision_evidence re WHERE re.attachment_id=attachments.public_id
        AND re.ticket_id=attachments.ticket_id AND re.revision=${target.ticket?.revision ?? null})))`);
  ensure(files.length === attachments.length, 403, 'Bukti tidak termasuk dalam draft atau revisi tiket ini');
  return files;
}

export async function recordRevision(db: Executor, ticketId: string, revision: number, actor: Actor, input: TicketForm, files: FileRow[]) {
  const { pos, fields } = input;
  const form = { ...pos, fields, title: input.title, description: input.description };
  await db.execute(sql`INSERT INTO ticket_revisions (ticket_id,revision,submitted_by,form,void_no,replacement_no)
    VALUES (${ticketId}::uuid,${revision},${actorKey(actor)},${JSON.stringify(form)}::jsonb,${pos?.voidNo ?? null},${pos?.replacementNo ?? null})`);
  for (const file of files) {
    await db.execute(sql`UPDATE attachments SET draft_id=NULL,ticket_id=${ticketId}::uuid WHERE public_id=${file.id}::uuid AND draft_id IS NOT NULL`);
    await db.execute(sql`INSERT INTO revision_evidence VALUES (${ticketId}::uuid,${revision},${file.id}::uuid)`);
  }
}

export async function duplicateVoid(db: Executor, numbers: string[], excluded?: string) {
  if (!numbers.length) return false;
  const candidates = sql.join(numbers.map(value => sql`${value}`), sql`,`);
  const result = await one<{ found: boolean }>(db, sql`SELECT EXISTS(
    SELECT 1 FROM ticket_revisions r JOIN tickets t ON t.public_id=r.ticket_id AND t.revision=r.revision
    WHERE t.kind='void' AND t.status<>'cancelled' AND t.public_id IS DISTINCT FROM ${excluded ?? null}::uuid
      AND (r.void_no IN (${candidates}) OR r.replacement_no IN (${candidates}))) AS found`);
  return result?.found ?? false;
}

export async function audit(db: Executor, id: string, actor: string, event: string, detail: object = {}) {
  await db.execute(sql`INSERT INTO ticket_events (public_id,ticket_id,actor_key,event_type,detail)
    VALUES (${randomUUID()}::uuid,${id}::uuid,${actor},${event},${JSON.stringify(detail)}::jsonb)`);
}

export async function notify(db: Executor, ticket: string, account: string | null, message: string,
  identity: string | null = null, email = true, approval?: { id: string; assigneeOnly: boolean }, outletWide = false) {
  if (!account) return;
  const id = randomUUID();
  await db.execute(sql`INSERT INTO notifications (public_id,account_id,outlet_identity_id,ticket_id,message,approval_id,approval_assignee_only,outlet_wide)
    SELECT ${id}::uuid,${account},${identity},t.public_id,t.number || ' · ' || ${message}::text,
      ${approval?.id ?? null}::uuid,${approval?.assigneeOnly ?? false},${outletWide}
    FROM tickets t WHERE t.public_id=${ticket}::uuid`);
  if (email) await db.execute(sql`INSERT INTO outbox (public_id,notification_id) VALUES (${randomUUID()}::uuid,${id}::uuid)`);
}

export async function notifyTeam(db: Executor, ticket: string, team: string, message: string) {
  const recipients = await rows<{ account_id: string }>(db, sql`SELECT m.account_id FROM team_members m
    JOIN accounts a ON a.public_id=m.account_id WHERE m.team_id=${team} AND a.enabled AND a.role IN ('agent','it_supervisor')`);
  for (const recipient of recipients) await notify(db, ticket, recipient.account_id, message);
}

export async function notifyTicketReporter(db: Executor, ticket: Ticket, message: string) {
  if (!ticket.outlet_id) {
    await notify(db, ticket.id, ticket.account_id, message, ticket.outlet_identity_id);
    return;
  }
  const recipients = await rows<{ public_id: string }>(db, sql`SELECT public_id FROM accounts WHERE enabled AND role='outlet'
    AND outlet_id=${ticket.outlet_id}`);
  for (const account of recipients) await notify(db, ticket.id, account.public_id, message, null, true, undefined, true);
  if (!recipients.some(account => account.public_id === ticket.account_id)) {
    await notify(db, ticket.id, ticket.account_id, message, ticket.outlet_identity_id);
  }
}

export async function notifyApprovalEscalation(db: Executor, ticket: string, approvalId: string, escalation: string | null,
  assigned: string | null, email: boolean) {
  const accounts = await rows<{ public_id: string }>(db, sql`SELECT public_id FROM accounts WHERE enabled
    AND public_id IS DISTINCT FROM ${assigned}::text
    AND (public_id=${escalation} OR (${assigned}::text IS NULL AND role='admin'))`);
  for (const account of accounts) await notify(db, ticket, account.public_id, 'Approval POS memerlukan tindak lanjut.', null, email,
    { id: approvalId, assigneeOnly: false });
}

export interface ApprovalRoute {
  primary_id: string | null; substitute_id: string | null; escalation_id: string | null;
}

export async function eligibleAreaSupervisor(db: Executor, area: string | null, account: string | null) {
  return Boolean(await one(db, sql`SELECT 1 FROM area_members m JOIN accounts a ON a.public_id=m.account_id
    WHERE m.area_id=${area} AND a.public_id=${account} AND a.enabled AND a.role='sa'`));
}

export async function approvalRoute(db: Executor, area: string | null) {
  return one<ApprovalRoute>(db, sql`SELECT a.escalation_id,
    CASE WHEN NOT a.primary_unavailable AND EXISTS (SELECT 1 FROM accounts ac JOIN area_members am ON am.account_id=ac.public_id
      WHERE ac.enabled AND ac.role='sa' AND am.area_id=a.area_id AND ac.public_id=a.primary_id)
      THEN a.primary_id END AS primary_id,
    CASE WHEN (a.substitute_from IS NULL OR a.substitute_from<=now()) AND (a.substitute_until IS NULL OR a.substitute_until>now())
      AND EXISTS (SELECT 1 FROM accounts ac JOIN area_members am ON am.account_id=ac.public_id
        WHERE ac.enabled AND ac.role='sa' AND am.area_id=a.area_id AND ac.public_id=a.substitute_id)
      THEN a.substitute_id END AS substitute_id
    FROM approval_routes a WHERE a.area_id=${area}`);
}

export async function initialStatus(db: Executor, actor: Actor, ticketId: string, revision: number, kind: TicketKind,
  channel: string | undefined, area: string | null) {
  if (!isPos(kind) || !needsApproval(kind, channel) || actor.role === 'sa') return 'new';
  ensure(area, 400, 'Pengajuan POS perlu outlet');
  const route = await approvalRoute(db, area);
  const cfg = await one<{ value: unknown }>(db, sql`SELECT value FROM settings WHERE name='approval_policy'`);
  const policy = approvalPolicy.parse(cfg?.value ?? exampleApprovalPolicy);
  const assigned = route?.primary_id ?? route?.substitute_id ?? null;
  const substitute = Boolean(assigned && assigned === route?.substitute_id);
  const approvalId = randomUUID();
  await db.execute(sql`INSERT INTO approval_steps
    (public_id,ticket_id,revision,assigned_to,assigned_at,escalation_to,status,is_substitute,stage,due_at,delay_policy)
    VALUES (${approvalId}::uuid,${ticketId}::uuid,${revision},${assigned},CASE WHEN ${assigned}::text IS NOT NULL THEN now() END,
      ${route?.escalation_id ?? null},'pending',${substitute},${substitute || !assigned ? 3 : 0},
      now()+${substitute || !assigned ? policy.repeat : policy.reminder}*interval '1 minute',${JSON.stringify(policy)}::jsonb)`);
  if (assigned) await notify(db, ticketId, assigned, 'Ada pengajuan POS menunggu approval.',
    null, policy.email, { id: approvalId, assigneeOnly: true });
  else await notifyApprovalEscalation(db, ticketId, approvalId, route?.escalation_id ?? null, null, policy.email);
  return 'approval_pending';
}

export const workflowPolicy = z.object({
  label: z.string().min(1).max(120), closeDays: z.number().int().positive().max(365),
  reopenDays: z.number().int().positive().max(365), evidenceRetentionDays: z.number().int().positive().max(3650),
});
export async function getWorkflow(db: Executor) {
  const setting = await one<{ value: unknown }>(db, sql`SELECT value FROM settings WHERE name='workflow_policy'`);
  return workflowPolicy.parse(setting?.value ?? { label: 'CONTOH', closeDays: 3, reopenDays: 7, evidenceRetentionDays: 180 });
}

function normalized(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalized);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, normalized(item)]));
  }
  return value;
}

export async function idempotent<T>(db: Executor, scope: string, key: string, input: unknown, run: () => Promise<T>) {
  const fingerprint = digest(JSON.stringify(normalized(input)));
  const claimed = await one(db, sql`INSERT INTO idempotency_records (scope,key,fingerprint)
    VALUES (${scope},${key},${fingerprint}) ON CONFLICT DO NOTHING RETURNING key`);
  if (!claimed) {
    const saved = await one<{ fingerprint: string; result: T }>(db,
      sql`SELECT fingerprint,result FROM idempotency_records WHERE scope=${scope} AND key=${key}`);
    ensure(saved && saved.fingerprint === fingerprint && saved.result, 409, 'Idempotency-Key sudah dipakai untuk permintaan lain');
    return saved.result;
  }
  const result = await run();
  await db.execute(sql`UPDATE idempotency_records SET result=${JSON.stringify(result)}::jsonb WHERE scope=${scope} AND key=${key}`);
  return result;
}
