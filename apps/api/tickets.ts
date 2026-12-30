import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { one, rows, type Database } from '../../db/database.js';
import { idSchema, priorityFor, resubmitInput, statuses, ticketInput, transitionActions, uid } from '../../packages/contracts.js';
import { actorKey, consumeSo, currentActor, internalActor } from './auth.js';
import { ensure } from './errors.js';
import { audit, canCorrect, canSubmit, categoryFor, duplicateVoid, getTicket, getWorkflow, idempotent, initialStatus,
  notify, notifyTeam, notifyTicketReporter, recordRevision, reporterJoins, reporterName, ticketColumns, ticketScope,
  validateDraft, validateFields, type Ticket } from './ticket-data.js';
import { activeStatuses, isPos, nextStatus, validateTicket } from './ticket-domain.js';

const idParams = z.object({ id: uid });
const positive = z.number().int().positive();
const reasonField = z.string().trim().min(1).max(2000);
const keyField = z.string().min(12).max(128).regex(/^[A-Za-z0-9:_-]+$/);
const transitionBody = z.object({
  action: z.enum(transitionActions), version: positive,
  reason: reasonField.optional(), solution: reasonField.optional(), soVerification: z.string().max(100).optional(),
});
const numberField = z.string().trim().toUpperCase().regex(/^SM\d+$/).max(40);

function numbers(pos?: { voidNo?: string; replacementNo?: string }) {
  return [pos?.voidNo, pos?.replacementNo].filter((value): value is string => Boolean(value));
}

export function ticketRoutes(app: FastifyInstance, db: Database) {
  app.get('/tickets', async request => {
    const actor = await currentActor(db, request);
    const query = z.object({ status: z.enum(statuses).optional(), before: z.string().max(70).optional(),
      statuses: z.string().max(256).transform(value => value.split(','))
        .pipe(z.array(z.enum(statuses)).min(1).max(statuses.length)).optional(),
      q: z.string().trim().max(100).optional(), outletId: idSchema.optional(),
      assignment: z.enum(['mine', 'unassigned']).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(30) }).parse(request.query);
    let cursor: { at: string; id: string } | undefined;
    if (query.before) {
      const [at, id] = query.before.split('|');
      cursor = { at: z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,6})?\+\d\d(?::\d\d)?$/).parse(at), id: uid.parse(id) };
    }
    const tickets = await rows<Ticket & { cursor_time: string; outlet_name: string | null; category_name: string; reporter_name: string }>(db,
      sql`SELECT ${ticketColumns},to_char(t.created_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.US') || '+00' AS cursor_time,
        o.name AS outlet_name,d.name AS department_name,c.name AS category_name,a.display_name AS assignee_name,${reporterName} FROM tickets t
        ${reporterJoins}
        LEFT JOIN outlets o ON o.public_id=t.outlet_id LEFT JOIN departments d ON d.public_id=t.department_id
        JOIN categories c ON c.public_id=t.category_id
        LEFT JOIN accounts a ON a.public_id=t.assignee_id
        WHERE ${ticketScope(actor)}
        ${query.status ? sql`AND t.status=${query.status}` : sql``}
        ${query.statuses ? sql`AND t.status IN (${sql.join(query.statuses.map(status => sql`${status}`), sql`, `)})` : sql``}
        ${query.outletId ? sql`AND t.outlet_id=${query.outletId}` : sql``}
        ${query.assignment === 'mine' ? sql`AND t.assignee_id=${actor.id}` :
      query.assignment === 'unassigned' ? sql`AND t.assignee_id IS NULL` : sql``}
        ${query.q ? sql`AND (
          strpos(lower(t.number),lower(${query.q}::text))>0 OR strpos(lower(o.name),lower(${query.q}::text))>0
          OR EXISTS (SELECT 1 FROM ticket_revisions r WHERE r.ticket_id=t.public_id AND r.revision=t.revision
            AND (r.void_no=upper(${query.q}::text) OR r.replacement_no=upper(${query.q}::text)))
        )` : sql``}
        ${cursor ? sql`AND (t.created_at,t.public_id)<(${cursor.at}::timestamptz,${cursor.id}::uuid)` : sql``}
        ORDER BY t.created_at DESC,t.public_id DESC LIMIT ${query.limit + 1}`);
    const items = tickets.slice(0, query.limit);
    const last = items.at(-1);
    return { items, next: tickets.length > query.limit && last ? last.cursor_time + '|' + last.id : null };
  });

  app.post('/tickets', async (request, reply) => {
    const actor = await currentActor(db, request);
    const input = ticketInput.parse(request.body);
    const key = keyField.parse(request.headers['idempotency-key']);
    const scope = await canSubmit(db, actor, input.outletId);
    const result = await db.transaction(tx => idempotent(tx, `submit:${actorKey(actor)}:${scope.outlet ?? scope.department}`, key, input, async () => {
      const category = await categoryFor(tx, input.categoryId, scope.area);
      ensure(category.audience === 'all' || category.audience === (scope.department ? 'office' : 'outlet'),
        403, 'Kategori tidak tersedia untuk lokasi pelapor');
      ensure(!isPos(category.kind) || scope.outlet, 400, 'Pengajuan POS harus berasal dari konteks outlet');
      validateFields(category, input.fields);
      const files = await validateDraft(tx, actor, input.draftId, scope, input.attachmentIds);
      validateTicket(category.kind, input, files.map(file => file.slot), category.photo_required);
      const duplicateWarning = category.kind === 'void' && await duplicateVoid(tx, numbers(input.pos));
      const prefix = category.kind === 'incident' ? 'INC' : 'REQ';
      const sequence = await one<{ month: string; value: number }>(tx, sql`INSERT INTO ticket_numbers (prefix,month,value)
        VALUES (${prefix},to_char(now() AT TIME ZONE 'Asia/Jakarta','YYMM'),1)
        ON CONFLICT (prefix,month) DO UPDATE SET value=ticket_numbers.value+1 RETURNING month,value`);
      ensure(sequence, 500, 'Nomor tiket tidak tersedia');
      const number = `${prefix}-${sequence.month}-${String(sequence.value).padStart(5, '0')}`;
      const id = randomUUID();
      const priority = input.impact && input.urgency ? priorityFor(input.impact, input.urgency) : category.default_priority;
      await tx.execute(sql`INSERT INTO tickets
        (public_id,number,account_id,outlet_identity_id,outlet_id,department_id,category_id,team_id,title,description,kind,priority,impact,urgency,contact,status,happened_at)
        VALUES (${id}::uuid,${number},${actor.id},${actor.crew_id},${scope.outlet},${scope.department},
          ${category.id},${category.team_id},${input.title},${input.description},${category.kind},${priority},
          ${input.impact ?? null},${input.urgency ?? null},${input.contact ?? null},'new',${input.pos?.happenedAt ?? null}::timestamptz)`);
      await recordRevision(tx, id, 1, actor, input, files);
      if (input.draftId) await tx.execute(sql`UPDATE ticket_drafts SET expires_at=now() WHERE public_id=${input.draftId}::uuid`);
      const status = await initialStatus(tx, actor, id, 1, category.kind, input.pos?.channel, scope.area);
      await tx.execute(sql`UPDATE tickets SET status=${status} WHERE public_id=${id}::uuid`);
      await audit(tx, id, actorKey(actor), 'submitted', { revision: 1, status, evidence: files.map(file => file.id),
        approvalBypass: actor.role === 'sa' && isPos(category.kind) });
      await notify(tx, id, actor.id, 'Pengajuan tiket diterima.', actor.crew_id);
      if (status === 'new') await notifyTeam(tx, id, category.team_id, 'Tiket baru di antrean tim.');
      return { id, number, status, duplicateWarning };
    }));
    reply.code(201);
    return result;
  });

  app.post('/tickets/duplicate-check', async request => {
    const actor = await currentActor(db, request);
    const input = z.object({ voidNo: numberField.optional(), replacementNo: numberField.optional(), ticketId: uid.optional() }).parse(request.body);
    if (input.ticketId) {
      const ticket = await getTicket(db, actor, input.ticketId);
      ensure(ticket.kind === 'void' && ticket.status === 'needs_correction' && canCorrect(actor, ticket), 403, 'Tiket tidak dapat direvisi');
    } else if (actor.role === 'sa') {
      ensure(actor.areas.length, 403, 'SA belum ditugaskan');
    } else await canSubmit(db, actor);
    return { duplicateWarning: await duplicateVoid(db, numbers(input), input.ticketId) };
  });

  app.get('/tickets/:id', async request => {
    const actor = await currentActor(db, request);
    const { id } = idParams.parse(request.params);
    const ticket = await getTicket(db, actor, id);
    const location = await one<Record<string, unknown>>(db, sql`
      SELECT o.name AS outlet_name,d.name AS department_name,c.name AS category_name,c.form_fields AS category_fields,
        ${reporterName},tm.name AS team_name,assigned.display_name AS assignee_name
      FROM tickets t
      ${reporterJoins}
      LEFT JOIN outlets o ON o.public_id=t.outlet_id LEFT JOIN departments d ON d.public_id=t.department_id
      JOIN categories c ON c.public_id=t.category_id JOIN teams tm ON tm.public_id=t.team_id
      LEFT JOIN accounts assigned ON assigned.public_id=t.assignee_id
      WHERE t.public_id=${id}::uuid`);
    const form = await one<{ form: unknown }>(db, sql`SELECT form FROM ticket_revisions WHERE ticket_id=${id}::uuid AND revision=${ticket.revision}`);
    const attachments = await rows(db, sql`SELECT a.public_id AS id,a.slot,a.filename,a.file_type,a.purged_at,
      NOT EXISTS (SELECT 1 FROM revision_evidence re WHERE re.attachment_id=a.public_id) AS supplemental
      FROM attachments a WHERE a.ticket_id=${id}::uuid AND (
        EXISTS (SELECT 1 FROM revision_evidence re WHERE re.attachment_id=a.public_id AND re.revision=${ticket.revision})
        OR NOT EXISTS (SELECT 1 FROM revision_evidence re WHERE re.attachment_id=a.public_id))
      ORDER BY a.slot,a.created_at`);
    return { ...ticket, ...location, form: form?.form, attachments };
  });

  app.get('/tickets/:id/activity', async request => {
    const actor = await currentActor(db, request);
    const { id } = idParams.parse(request.params);
    await getTicket(db, actor, id);
    return rows(db, sql`SELECT event_type,detail,created_at FROM ticket_events WHERE ticket_id=${id}::uuid ORDER BY created_at,public_id LIMIT 200`);
  });

  app.get('/tickets/:id/comments', async request => {
    const actor = await currentActor(db, request);
    const { id } = idParams.parse(request.params);
    await getTicket(db, actor, id);
    return rows(db, sql`SELECT public_id AS id,body,author,internal,created_at FROM comments
      WHERE ticket_id=${id}::uuid AND (${internalActor(actor)} OR NOT internal) ORDER BY created_at,public_id LIMIT 200`);
  });

  app.post('/tickets/:id/comments', async (request, reply) => {
    const actor = await currentActor(db, request);
    const { id } = idParams.parse(request.params);
    const { body, internal } = z.object({ body: z.string().trim().min(1).max(4000), internal: z.boolean().default(false) }).parse(request.body);
    ensure(actor.role !== 'management' && actor.role !== 'admin' && (!internal || internalActor(actor)), 403, 'Komentar tidak diizinkan');
    await db.transaction(async tx => {
      const ticket = await getTicket(tx, actor, id, true);
      await tx.execute(sql`INSERT INTO comments (public_id,ticket_id,actor_key,author,body,internal)
        VALUES (${randomUUID()}::uuid,${id}::uuid,${actorKey(actor)},${actor.crew_name ?? actor.display_name},${body},${internal})`);
      if (!internal && internalActor(actor)) {
        await tx.execute(sql`UPDATE tickets SET first_response_at=coalesce(first_response_at,now()),updated_at=now() WHERE public_id=${id}::uuid`);
        await notify(tx, id, ticket.account_id, 'Ada tanggapan pada tiket Anda.', ticket.outlet_identity_id);
      } else if (!internal && !internalActor(actor)) {
        await notify(tx, id, ticket.assignee_id, 'Ada komentar dari pelapor.');
      }
    });
    reply.code(201);
    return { ok: true };
  });

  app.post('/tickets/:id/pos/resubmissions', async request => {
    const actor = await currentActor(db, request);
    const { id } = idParams.parse(request.params);
    const input = resubmitInput.parse(request.body);
    const key = keyField.parse(request.headers['idempotency-key']);
    return db.transaction(async tx => {
      const access = await getTicket(tx, actor, id);
      ensure(isPos(access.kind) && canCorrect(actor, access), 403, 'Koreksi tidak diizinkan');
      return idempotent(tx, `resubmit:${actorKey(actor)}:${id}`, key, input, async () => {
        const ticket = await getTicket(tx, actor, id, true);
        ensure(ticket.status === 'needs_correction' && ticket.version === input.version, 409, 'Status atau versi tiket berubah');
        const scope = await canSubmit(tx, actor, ticket.outlet_id ?? undefined);
        const category = await categoryFor(tx, ticket.category_id, scope.area, false);
        const fields = { ...input, categoryId: category.id };
        validateFields(category, input.fields);
        const files = await validateDraft(tx, actor, input.draftId, { ...scope, ticket }, input.attachmentIds);
        validateTicket(ticket.kind, fields, files.map(file => file.slot), category.photo_required);
        const duplicateWarning = ticket.kind === 'void' && await duplicateVoid(tx, numbers(input.pos), ticket.id);
        const revision = ticket.revision + 1;
        await recordRevision(tx, id, revision, actor, fields, files);
        if (input.draftId) await tx.execute(sql`UPDATE ticket_drafts SET expires_at=now() WHERE public_id=${input.draftId}::uuid`);
        const status = await initialStatus(tx, actor, id, revision, ticket.kind, input.pos?.channel, scope.area);
        await tx.execute(sql`UPDATE tickets SET revision=${revision},version=version+1,status=${status},team_id=${category.team_id},
          assignee_id=NULL,title=${input.title},description=${input.description},happened_at=${input.pos!.happenedAt}::timestamptz,updated_at=now()
          WHERE public_id=${id}::uuid`);
        await audit(tx, id, actorKey(actor), 'resubmitted', { before: ticket.revision, revision, status,
          evidence: files.map(file => file.id), approvalBypass: actor.role === 'sa' });
        await notify(tx, id, actor.id, 'Revisi pengajuan diterima.', actor.crew_id);
        if (status === 'new') await notifyTeam(tx, id, category.team_id, 'Pengajuan dikirim ulang dan siap ditangani.');
        return { id, number: ticket.number, revision, status, duplicateWarning };
      });
    });
  });

  const transition = async (request: FastifyRequest, review = false) => {
    const actor = await currentActor(db, request);
    const { id } = idParams.parse(request.params);
    const body = transitionBody.parse(request.body);
    const requesterActions = ['confirm', 'unresolved', 'reopen', 'cancel'];
    ensure(review === (body.action === 'return' || body.action === 'reject'), 400, 'Gunakan endpoint tindakan yang sesuai');
    return db.transaction(async tx => {
      const asSo = actor.role === 'outlet' && body.soVerification && requesterActions.includes(body.action);
      const ticket = await getTicket(tx, actor, id, true, Boolean(asSo));
      ensure(ticket.version === body.version, 409, 'Versi tiket berubah');
      const status = nextStatus(ticket.status, body.action, ticket.kind, body.reason, body.solution);
      const policy = await getWorkflow(tx);
      let who = actorKey(actor);
      if (requesterActions.includes(body.action)) {
        if (asSo || (ticket.outlet_id && ['confirm', 'unresolved'].includes(body.action))) {
          who = await consumeSo(tx, actor, id, ticket.version, body.action, body.soVerification);
        } else {
          ensure(actor.id === ticket.account_id && (actor.role !== 'outlet' || actor.crew_id === ticket.outlet_identity_id)
            && ['office', 'outlet', 'sa'].includes(actor.role), 403, 'Tindakan hanya untuk pengaju atau SO yang berwenang');
        }
        if (body.action === 'reopen') {
          ensure(ticket.closed_at && Date.now() - new Date(ticket.closed_at).valueOf() <= policy.reopenDays * 86400000,
            409, 'Jendela buka ulang telah lewat');
        }
      } else {
        ensure(internalActor(actor) && (ticket.assignee_id === actor.id || actor.role === 'it_supervisor'
          || (review && actor.teams.includes(ticket.team_id))), 403, 'Tindakan hanya untuk tim IT berwenang');
      }
      await tx.execute(sql`UPDATE tickets SET status=${status},version=version+1,updated_at=now(),
        solution=CASE WHEN ${body.action}='resolve' THEN ${body.solution ?? null} ELSE solution END,
        resolved_at=CASE WHEN ${body.action}='resolve' THEN now()
          WHEN ${body.action} IN ('unresolved','reopen') THEN NULL ELSE resolved_at END,
        close_due_at=CASE WHEN ${body.action}='resolve' THEN now()+${policy.closeDays}*interval '1 day' ELSE NULL END,
        closed_at=CASE WHEN ${status}='closed' THEN now() WHEN ${status}='reopened' THEN NULL ELSE closed_at END,
        terminal_at=CASE WHEN ${status} IN ('closed','cancelled','rejected_it') THEN now()
          WHEN ${status}='reopened' THEN NULL ELSE terminal_at END
        WHERE public_id=${id}::uuid`);
      if (status === 'cancelled') {
        await tx.execute(sql`UPDATE approval_steps SET status='cancelled',due_at=NULL WHERE ticket_id=${id}::uuid AND status='pending'`);
      }
      await audit(tx, id, who, body.action, { from: ticket.status, status, reason: body.reason ?? null, revision: ticket.revision });
      if (status === 'resolved' || status === 'needs_correction') {
        await notifyTicketReporter(tx, ticket, status === 'resolved' ? 'Tiket selesai dikerjakan.' : 'Pengajuan perlu perbaikan.');
      } else {
        await notify(tx, id, ticket.account_id, 'Status tiket Anda diperbarui.', ticket.outlet_identity_id);
      }
      if (body.action === 'reopen') await notifyTeam(tx, id, ticket.team_id, 'Tiket dibuka lagi dan perlu ditangani.');
      if (body.action === 'unresolved') {
        await notify(tx, id, ticket.assignee_id, 'Ada tiket yang perlu ditangani kembali.');
      }
      return { status, version: ticket.version + 1 };
    });
  };
  app.post('/tickets/:id/transitions', request => transition(request));
  app.post('/tickets/:id/pos/reviews', request => transition(request, true));

  app.post('/tickets/:id/assignments', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'it_supervisor', 403, 'Penugasan memerlukan Supervisor IT');
    const { id } = idParams.parse(request.params);
    const { assigneeId, version } = z.object({ assigneeId: idSchema, version: positive }).parse(request.body);
    return db.transaction(async tx => {
      const ticket = await getTicket(tx, actor, id, true);
      ensure(ticket.version === version && (ticket.status === 'new' || ticket.status === 'reopened'
        || activeStatuses.includes(ticket.status)), 409, 'Penugasan tidak berlaku pada status ini');
      const member = await one(tx, sql`SELECT a.public_id FROM accounts a JOIN team_members m ON m.account_id=a.public_id
        WHERE a.enabled AND a.role IN ('agent','it_supervisor') AND a.public_id=${assigneeId} AND m.team_id=${ticket.team_id}`);
      ensure(member, 400, 'Agent bukan anggota aktif tim');
      const status = ['new', 'reopened'].includes(ticket.status) ? 'assigned' : ticket.status;
      await tx.execute(sql`UPDATE tickets SET status=${status},assignee_id=${assigneeId},version=version+1,updated_at=now() WHERE public_id=${id}::uuid`);
      await audit(tx, id, actorKey(actor), 'assigned', { assigneeId, status });
      await notify(tx, id, assigneeId, 'Ada tiket yang ditugaskan kepada Anda.');
      return { status, version: version + 1 };
    });
  });

  app.post('/tickets/:id/priority-overrides', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'it_supervisor', 403, 'Override memerlukan Supervisor IT');
    const { id } = idParams.parse(request.params);
    const { priority, version, reason } = z.object({ priority: z.number().int().min(1).max(4), version: positive, reason: reasonField }).parse(request.body);
    await db.transaction(async tx => {
      const ticket = await getTicket(tx, actor, id, true);
      ensure(ticket.version === version, 409, 'Versi tiket berubah');
      await tx.execute(sql`UPDATE tickets SET priority=${priority},version=version+1,updated_at=now() WHERE public_id=${id}::uuid`);
      await audit(tx, id, actorKey(actor), 'priority_overridden', { before: ticket.priority, priority, reason });
    });
    return { ok: true };
  });
}
