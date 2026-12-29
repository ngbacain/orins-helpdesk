import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, rows, type Database, type Executor } from '../../db/database.js';
import { approvalPolicy, idSchema, uid } from '../../packages/contracts.js';
import { actorKey, currentActor } from './auth.js';
import { ensure } from './errors.js';
import { approvalRoute, audit, eligibleAreaSupervisor, getTicket, notify, notifyTeam, reporterJoins, reporterName } from './ticket-data.js';

export interface Approval {
  id: string; ticket_id: string; revision: number; assigned_to: string | null; escalation_to: string | null;
  status: string; is_substitute: boolean; stage: number; delay_policy: unknown;
}

export const approvalColumns = sql`public_id AS id,ticket_id,revision,assigned_to,escalation_to,status,is_substitute,stage,delay_policy,created_at`;

export async function openApproval(db: Executor, id: string) {
  const approval = await one<Approval>(db, sql`SELECT ${approvalColumns} FROM approval_steps WHERE public_id=${id}::uuid FOR UPDATE`);
  ensure(approval?.status === 'pending', 409, 'Approval sudah diputuskan atau dibatalkan');
  return approval;
}

export function approvalRoutes(app: FastifyInstance, db: Database) {
  app.get('/approvals/:id/candidates', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'admin', 403, 'Khusus Super Admin');
    const { id } = z.object({ id: uid }).parse(request.params);
    return rows(db, sql`SELECT a.public_id AS id,a.display_name FROM approval_steps s JOIN tickets t ON t.public_id=s.ticket_id
      JOIN outlets o ON o.public_id=t.outlet_id JOIN area_members m ON m.area_id=o.area_id
      JOIN accounts a ON a.public_id=m.account_id WHERE s.public_id=${id}::uuid AND s.status='pending'
      AND a.enabled AND a.role='sa' AND a.public_id IS DISTINCT FROM s.assigned_to ORDER BY a.display_name`);
  });
  app.get('/approvals', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'sa' || actor.role === 'admin', 403, 'Tidak memiliki akses ke antrean approval');
    return rows(db, sql`SELECT a.public_id AS id,a.ticket_id,a.assigned_to,a.created_at,a.is_substitute,t.number,t.title,t.version,
      o.name AS outlet_name,o.area_id,${reporterName} FROM approval_steps a JOIN tickets t ON t.public_id=a.ticket_id
      ${reporterJoins}
      JOIN outlets o ON o.public_id=t.outlet_id WHERE a.status='pending' AND t.status='approval_pending' AND t.revision=a.revision
      AND (${actor.role === 'admin'} OR EXISTS (SELECT 1 FROM area_members m WHERE m.area_id=o.area_id AND m.account_id=${actor.id}))
      ORDER BY a.created_at LIMIT 100`);
  });
  app.post('/approvals/:id/decisions', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'sa', 403, 'Keputusan membutuhkan SA yang ditugaskan');
    const { id } = z.object({ id: uid }).parse(request.params);
    const body = z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().trim().min(1).max(2000).optional(),
      version: z.number().int().positive() }).parse(request.body);
    if (body.decision === 'reject') ensure(body.reason, 400, 'Alasan penolakan wajib');
    return db.transaction(async tx => {
      const ref = await one<{ ticket_id: string }>(tx, sql`SELECT ticket_id FROM approval_steps WHERE public_id=${id}::uuid`);
      ensure(ref, 404, 'Approval tidak ditemukan');
      const ticket = await getTicket(tx, actor, ref.ticket_id, true);
      const approval = await openApproval(tx, id);
      ensure(approval.assigned_to === actor.id, 403, 'Approval ditugaskan kepada SA lain');
      if (approval.is_substitute) {
        const location = await one<{ area_id: string }>(tx, sql`SELECT area_id FROM outlets WHERE public_id=${ticket.outlet_id}`);
        const route = await approvalRoute(tx, location?.area_id ?? null);
        ensure(route?.substitute_id === actor.id, 403, 'Penugasan pengganti tidak lagi berlaku');
      }
      ensure(ticket.version === body.version && approval.revision === ticket.revision && ticket.status === 'approval_pending',
        409, 'Versi atau status pengajuan berubah');
      const approved = body.decision === 'approve';
      const status = approved ? 'new' : 'approval_rejected';
      await tx.execute(sql`UPDATE approval_steps SET status=${approved ? 'approved' : 'rejected'},due_at=NULL WHERE public_id=${id}::uuid`);
      await tx.execute(sql`UPDATE tickets SET status=${status},version=version+1,updated_at=now(),
        terminal_at=CASE WHEN ${approved} THEN NULL ELSE now() END WHERE public_id=${ticket.id}::uuid`);
      await audit(tx, ticket.id, actorKey(actor), approved ? 'approval_approved' : 'approval_rejected',
        { status, reason: body.reason ?? null, revision: ticket.revision });
      await notify(tx, ticket.id, ticket.account_id, 'Keputusan approval tersedia.', ticket.outlet_identity_id);
      if (approved) await notifyTeam(tx, ticket.id, ticket.team_id, 'Pengajuan disetujui dan siap ditangani.');
      return { status, version: ticket.version + 1 };
    });
  });
  app.post('/approvals/:id/assignments', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'admin', 403, 'Pengalihan manual memerlukan Super Admin');
    const { id } = z.object({ id: uid }).parse(request.params);
    const body = z.object({ assigneeId: idSchema, reason: z.string().trim().min(1).max(2000) }).parse(request.body);
    return db.transaction(async tx => {
      const ref = await one<{ ticket_id: string }>(tx, sql`SELECT ticket_id FROM approval_steps WHERE public_id=${id}::uuid`);
      ensure(ref, 404, 'Approval tidak ditemukan');
      const ticket = await getTicket(tx, actor, ref.ticket_id, true);
      const approval = await openApproval(tx, id);
      ensure(ticket.status === 'approval_pending' && ticket.revision === approval.revision, 409, 'Approval tidak aktif');
      const location = await one<{ area_id: string }>(tx, sql`SELECT area_id FROM outlets WHERE public_id=${ticket.outlet_id}`);
      ensure(approval.assigned_to !== body.assigneeId && await eligibleAreaSupervisor(tx, location?.area_id ?? null, body.assigneeId),
        400, 'Pilih Supervisor Area aktif dari area tiket');
      const policy = approvalPolicy.parse(approval.delay_policy);
      await tx.execute(sql`UPDATE approval_steps SET assigned_to=${body.assigneeId},assigned_at=now(),is_substitute=false,
        stage=3,due_at=now()+${policy.repeat}*interval '1 minute' WHERE public_id=${id}::uuid`);
      await audit(tx, ticket.id, actorKey(actor), 'approval_reassigned', { before: approval.assigned_to,
        after: body.assigneeId, reason: body.reason, revision: ticket.revision });
      await notify(tx, ticket.id, body.assigneeId, 'Ada pengajuan POS yang dialihkan.', null, policy.email, { id, assigneeOnly: true });
      return { ok: true };
    });
  });
}
