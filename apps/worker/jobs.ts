import { sql } from 'drizzle-orm';
import { one, rows, type Database } from '../../db/database.js';
import { approvalPolicy } from '../../packages/contracts.js';
import { approvalColumns, type Approval } from '../api/approvals.js';
import { approvalRoute, audit, notify } from '../api/ticket-data.js';

export async function processDue(db: Database, now = new Date()) {
  const iso = now.toISOString();
  const due = await rows<{ id: string; ticket_id: string }>(db, sql`SELECT public_id AS id,ticket_id FROM approval_steps
    WHERE status='pending' AND due_at<=${iso}::timestamptz ORDER BY due_at LIMIT 50`);
  for (const item of due) {
    await db.transaction(async tx => {
      const ticket = await one<{ id: string; revision: number; area_id: string; status: string }>(tx, sql`
        SELECT t.public_id AS id,t.revision,o.area_id,t.status FROM tickets t JOIN outlets o ON o.public_id=t.outlet_id
        WHERE t.public_id=${item.ticket_id}::uuid FOR UPDATE OF t SKIP LOCKED`);
      if (!ticket || ticket.status !== 'approval_pending') return;
      const step = await one<Approval & { created_at: Date | string }>(tx, sql`SELECT ${approvalColumns} FROM approval_steps WHERE public_id=${item.id}::uuid
        AND status='pending' AND revision=${ticket.revision} AND due_at<=${iso}::timestamptz FOR UPDATE`);
      if (!step) return;
      const policy = approvalPolicy.parse(step.delay_policy);
      const route = await approvalRoute(tx, ticket.area_id);
      let assigned = step.assigned_to;
      let substitute = step.is_substitute;
      let assignedAt: string | null = null;
      const original = new Date(step.created_at).valueOf();
      const next = (minutes: number, from = now.valueOf()) => new Date(from + minutes * 60000).toISOString();
      const escalation = route?.escalation_id ?? step.escalation_to;
      let nextAt: string;
      if (step.stage === 0) nextAt = next(policy.escalation, original);
      else if (step.stage === 1) nextAt = next(policy.substitute, original);
      else {
        if ((!substitute || assigned !== route?.substitute_id) && route?.substitute_id && route.substitute_id !== assigned) {
          assigned = route.substitute_id;
          substitute = true;
          assignedAt = iso;
        }
        nextAt = next(policy.repeat);
      }
      const event = assignedAt ? 'approval_reassigned' : step.stage === 0 ? 'approval_reminder' : 'approval_escalated';
      const message = assignedAt ? 'Ada pengajuan POS yang dialihkan.' : 'Pengajuan POS masih menunggu approval.';
      await tx.execute(sql`UPDATE approval_steps SET assigned_to=${assigned},is_substitute=${substitute},
        assigned_at=coalesce(${assignedAt}::timestamptz,assigned_at),stage=least(stage+1,3),due_at=${nextAt}::timestamptz WHERE public_id=${step.id}::uuid`);
      await audit(tx, ticket.id, 'worker', event, { revision: ticket.revision, stage: step.stage,
        before: step.assigned_to, assigned, nextAt });
      await notify(tx, ticket.id, assigned, message, null, policy.email, { id: step.id, assigneeOnly: true });
      if (step.stage > 0 && escalation !== assigned) {
        await notify(tx, ticket.id, escalation, 'Approval POS memerlukan tindak lanjut.', null, policy.email,
          { id: step.id, assigneeOnly: false });
      }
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

export type Deliver = (email: string, text: string, notificationId: string) => Promise<void>;

export async function deliverDue(db: Database, deliver: Deliver, now = new Date()) {
  const iso = now.toISOString();
  const due = await rows<{ id: string }>(db, sql`SELECT public_id AS id FROM outbox WHERE sent_at IS NULL AND failed_at IS NULL
    AND due_at<=${iso}::timestamptz ORDER BY due_at LIMIT 25`);
  for (const candidate of due) {
    await db.transaction(async tx => {
      const job = await one<{ id: string; attempts: number; notification_id: string; email: string; enabled: boolean; message: string;
        approval_id: string | null; account_id: string; approval_assignee_only: boolean }>(tx, sql`
        SELECT b.public_id AS id,b.attempts,b.notification_id,a.email,a.enabled,n.message,n.approval_id,n.account_id,n.approval_assignee_only
        FROM outbox b JOIN notifications n ON n.public_id=b.notification_id JOIN accounts a ON a.public_id=n.account_id
        WHERE b.public_id=${candidate.id}::uuid AND b.sent_at IS NULL AND b.failed_at IS NULL AND b.due_at<=${iso}::timestamptz
        FOR UPDATE OF b SKIP LOCKED`);
      if (!job) return;
      const step = job.approval_id ? await one<{ status: string; assigned_to: string | null }>(tx, sql`
        SELECT status,assigned_to FROM approval_steps WHERE public_id=${job.approval_id}::uuid FOR SHARE`) : null;
      if (!job.enabled || (step && (step.status !== 'pending'
        || (job.approval_assignee_only && step.assigned_to !== job.account_id)))) {
        await tx.execute(sql`UPDATE outbox SET failed_at=now(),last_error='notifikasi tidak berlaku' WHERE public_id=${job.id}::uuid`);
        return;
      }
      try {
        await deliver(job.email, job.message, job.notification_id);
        await tx.execute(sql`UPDATE outbox SET sent_at=now(),attempts=attempts+1,last_error=NULL WHERE public_id=${job.id}::uuid`);
      } catch {
        const delay = Math.min(2 ** (job.attempts + 1), 60);
        await tx.execute(sql`UPDATE outbox SET attempts=attempts+1,last_error='pengiriman SMTP gagal',
          due_at=${iso}::timestamptz+${delay}*interval '1 minute',
          failed_at=CASE WHEN attempts>=4 THEN now() ELSE NULL END WHERE public_id=${job.id}::uuid`);
      }
    });
  }
}
