import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { one, rows, type Database } from '../../db/database.js';
import { approvalPolicy } from '../../packages/contracts.js';
import { approvalColumns, type Approval } from '../api/approvals.js';
import { approvalRoute, audit, eligibleAreaSupervisor, notify, notifyApprovalEscalation } from '../api/ticket-data.js';

export async function processDue(db: Database, now = new Date()) {
  const iso = now.toISOString();
  const due = await rows<{ id: string; ticket_id: string }>(db, sql`SELECT s.public_id AS id,s.ticket_id FROM approval_steps s
    JOIN tickets t ON t.public_id=s.ticket_id JOIN outlets o ON o.public_id=t.outlet_id
    WHERE s.status='pending' AND (s.due_at<=${iso}::timestamptz OR (s.assigned_to IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM area_members m JOIN accounts a ON a.public_id=m.account_id
      WHERE m.area_id=o.area_id AND m.account_id=s.assigned_to AND a.enabled AND a.role='sa'
    ))) ORDER BY s.due_at LIMIT 50`);
  for (const item of due) {
    await db.transaction(async tx => {
      const ticket = await one<{ id: string; revision: number; area_id: string; status: string }>(tx, sql`
        SELECT t.public_id AS id,t.revision,o.area_id,t.status FROM tickets t JOIN outlets o ON o.public_id=t.outlet_id
        WHERE t.public_id=${item.ticket_id}::uuid FOR UPDATE OF t SKIP LOCKED`);
      if (!ticket || ticket.status !== 'approval_pending') return;
      const step = await one<Approval & { created_at: Date | string; due: boolean }>(tx, sql`SELECT ${approvalColumns},
        due_at<=${iso}::timestamptz AS due FROM approval_steps WHERE public_id=${item.id}::uuid
        AND status='pending' AND revision=${ticket.revision} FOR UPDATE`);
      if (!step) return;
      const policy = approvalPolicy.parse(step.delay_policy);
      const route = await approvalRoute(tx, ticket.area_id);
      let assigned = step.assigned_to;
      let substitute = step.is_substitute;
      const stillEligible = await eligibleAreaSupervisor(tx, ticket.area_id, assigned) && (!substitute || route?.substitute_id === assigned);
      if (!step.due && (stillEligible || !assigned)) return;
      const original = new Date(step.created_at).valueOf();
      const next = (minutes: number, from = now.valueOf()) => new Date(from + minutes * 60000).toISOString();
      const escalation = route?.escalation_id ?? step.escalation_to;
      let nextAt: string;
      let stage = Math.min(step.stage + 1, 3);
      if (!stillEligible) {
        assigned = route?.primary_id ?? route?.substitute_id ?? null;
        substitute = Boolean(assigned && assigned === route?.substitute_id);
        stage = 3;
        nextAt = next(policy.repeat);
      } else if (step.stage === 0) nextAt = next(policy.escalation, original);
      else if (step.stage === 1) nextAt = next(policy.substitute, original);
      else {
        if (step.stage === 2 && route?.substitute_id && route.substitute_id !== assigned) {
          assigned = route.substitute_id;
          substitute = true;
        }
        nextAt = next(policy.repeat);
      }
      const changed = assigned !== step.assigned_to;
      const event = changed ? 'approval_reassigned' : stillEligible && step.stage === 0 ? 'approval_reminder' : 'approval_escalated';
      const message = changed ? 'Ada pengajuan POS yang dialihkan.' : 'Pengajuan POS masih menunggu approval.';
      await tx.execute(sql`UPDATE approval_steps SET assigned_to=${assigned},is_substitute=${substitute},
        assigned_at=CASE WHEN ${changed} THEN CASE WHEN ${assigned}::text IS NULL THEN NULL ELSE ${iso}::timestamptz END ELSE assigned_at END,
        escalation_to=${escalation},stage=${stage},due_at=${nextAt}::timestamptz WHERE public_id=${step.id}::uuid`);
      await audit(tx, ticket.id, 'worker', event, { revision: ticket.revision, stage: step.stage,
        before: step.assigned_to, assigned, nextAt });
      await notify(tx, ticket.id, assigned, message, null, policy.email, { id: step.id, assigneeOnly: true });
      if (step.stage > 0 || !stillEligible) await notifyApprovalEscalation(tx, ticket.id, step.id, escalation, assigned, policy.email);
    });
  }
  const closing = await rows<{ id: string; version: number }>(db, sql`SELECT public_id AS id,version FROM tickets
    WHERE status='resolved' AND close_due_at<=${iso}::timestamptz ORDER BY close_due_at LIMIT 50`);
  for (const job of closing) {
    await db.transaction(async tx => {
      const closed = await one<{ account_id: string; outlet_identity_id: string | null }>(tx, sql`UPDATE tickets
        SET status='closed',version=version+1,closed_at=${iso}::timestamptz,terminal_at=${iso}::timestamptz,close_due_at=NULL,updated_at=now()
        WHERE public_id=${job.id}::uuid AND version=${job.version} AND status='resolved'
          AND close_due_at<=${iso}::timestamptz RETURNING account_id,outlet_identity_id`);
      if (!closed) return;
      await audit(tx, job.id, 'worker', 'auto_closed', { from: 'resolved', status: 'closed' });
      await notify(tx, job.id, closed.account_id, 'Tiket ditutup setelah masa konfirmasi.', closed.outlet_identity_id);
    });
  }
}

export type Deliver = (email: string, text: string, notificationId: string, ticketId: string) => Promise<void>;

export async function deliverDue(db: Database, deliver: Deliver, now = new Date()) {
  const iso = now.toISOString();
  const due = await rows<{ id: string }>(db, sql`SELECT public_id AS id FROM outbox WHERE sent_at IS NULL AND failed_at IS NULL
    AND due_at<=${iso}::timestamptz AND (lease_until IS NULL OR lease_until<=${iso}::timestamptz) ORDER BY due_at LIMIT 25`);
  for (const candidate of due) {
    const token = randomUUID();
    const work = await db.transaction(async tx => {
      const job = await one<{ id: string; attempts: number; notification_id: string; email: string; enabled: boolean; message: string;
        approval_id: string | null; account_id: string; approval_assignee_only: boolean; ticket_id: string }>(tx, sql`
        SELECT b.public_id AS id,b.attempts,b.notification_id,a.email,a.enabled,n.message,n.approval_id,n.account_id,n.approval_assignee_only,n.ticket_id
        FROM outbox b JOIN notifications n ON n.public_id=b.notification_id JOIN accounts a ON a.public_id=n.account_id
        WHERE b.public_id=${candidate.id}::uuid AND b.sent_at IS NULL AND b.failed_at IS NULL AND b.due_at<=${iso}::timestamptz
        AND (b.lease_until IS NULL OR b.lease_until<=${iso}::timestamptz)
        FOR UPDATE OF b SKIP LOCKED`);
      if (!job) return;
      const step = job.approval_id ? await one<{ status: string; assigned_to: string | null }>(tx, sql`
        SELECT status,assigned_to FROM approval_steps WHERE public_id=${job.approval_id}::uuid`) : null;
      if (!job.enabled || (step && (step.status !== 'pending'
        || (job.approval_assignee_only && step.assigned_to !== job.account_id)))) {
        await tx.execute(sql`UPDATE outbox SET failed_at=now(),last_error='notifikasi tidak berlaku' WHERE public_id=${job.id}::uuid`);
        return;
      }
      await tx.execute(sql`UPDATE outbox SET lease_token=${token}::uuid,lease_until=${iso}::timestamptz+interval '2 minutes'
        WHERE public_id=${job.id}::uuid`);
      return job;
    });
    if (!work) continue;
    let sent = false;
    try {
      await deliver(work.email, work.message, work.notification_id, work.ticket_id);
      sent = true;
    } catch { /* Waktu percobaan berikutnya disimpan bersama hasil klaim. */ }
    const retry = Math.min(2 ** (work.attempts + 1), 60);
    await db.execute(sql`UPDATE outbox SET attempts=attempts+1,lease_token=NULL,lease_until=NULL,
      sent_at=CASE WHEN ${sent} THEN now() ELSE NULL END,last_error=CASE WHEN ${sent} THEN NULL ELSE 'pengiriman SMTP gagal' END,
      due_at=CASE WHEN ${sent} THEN due_at ELSE ${iso}::timestamptz+${retry}*interval '1 minute' END,
      failed_at=CASE WHEN NOT ${sent} AND attempts>=4 THEN now() ELSE NULL END
      WHERE public_id=${work.id}::uuid AND lease_token=${token}::uuid`);
  }
}
