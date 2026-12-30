import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createApp } from '../../apps/api/app.js';
import { diskStorage } from '../../apps/api/storage.js';
import { deliverDue, processDue } from '../../apps/worker/jobs.js';
import { expireEvidence } from '../../apps/worker/retention.js';
import { migrate, one } from '../../db/database.js';
import { emptyDatabase, fixture, png, syntheticCredentials } from '../support/fixture.js';

let app: FastifyInstance;
let env: Awaited<ReturnType<typeof fixture>>;
let directory: string;
beforeAll(async () => {
  env = await fixture();
  await migrate(env.db);
  directory = await mkdtemp(join(tmpdir(), 'orins-api-'));
  app = await createApp(env.db, diskStorage(directory));
}, 30000);
afterAll(async () => {
  if (app) await app.close();
  if (env) await env.db.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function request(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, cookie?: string, payload?: object, key?: string) {
  return app.inject({ method, url: '/api/v1' + path, payload,
    headers: { ...(cookie ? { cookie } : {}), ...(key ? { 'idempotency-key': key } : {}) } });
}
const expectCode = (result: { statusCode: number; body: string }, code: number) => expect(result.statusCode, result.body).toBe(code);
async function login(id: string, identify?: string, password = env.credentials.password) {
  const response = await request('POST', '/auth/login', undefined, { email: id + '@contoh.invalid', password });
  expectCode(response, 200);
  const cookie = response.cookies[0]!;
  const value = cookie.name + '=' + cookie.value;
  if (identify) expectCode(await request('POST', '/auth/outlet/identify', value, { identityId: identify, pin: env.credentials.crewPin }), 200);
  return value;
}

function sendImage(cookie: string, path: string, bytes = png) {
  const boundary = 'orins_' + randomUUID().replaceAll('-', '');
  const payload = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="contoh.png"\r\nContent-Type: image/png\r\n\r\n`),
    bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]);
  return app.inject({ method: 'POST', url: '/api/v1' + path, payload,
    headers: { cookie, 'content-type': `multipart/form-data; boundary=${boundary}` } });
}

async function upload(cookie: string, ticketId?: string, slot = 'void', bytes = png) {
  const draft = await request('POST', '/ticket-drafts', cookie, { ticketId });
  expectCode(draft, 201);
  const draftId = draft.json().id as string;
  const result = await sendImage(cookie, `/ticket-drafts/${draftId}/attachments?slot=${slot}`, bytes);
  return { draftId, result };
}

const basic = { categoryId: 'outlet-incident', title: 'CONTOH Printer', description: 'Printer tidak mencetak' };
const voidForm = (number: string, channel: string) => ({ categoryId: 'pos-void', title: 'CONTOH Void', description: 'Pengajuan transaksi',
  pos: { pic: 'CONTOH Crew', happenedAt: new Date(Date.now() - 3600000).toISOString(), voidKind: 'cancel', voidNo: number, channel } });
const transition = (cookie: string, id: string, action: string, version: number, more: object = {}) =>
  request('POST', `/tickets/${id}/transitions`, cookie, { action, version, ...more });

it('menolak baseline bigint pada database legacy dan menjaga baris yang sudah ada', async () => {
  const { db } = emptyDatabase();
  try {
    await db.execute(sql`CREATE TABLE schema_migrations (name text PRIMARY KEY)`);
    await db.execute(sql`INSERT INTO schema_migrations VALUES ('0001_mvp.sql')`);
    await db.execute(sql`CREATE TABLE departments (id text PRIMARY KEY, name text NOT NULL)`);
    await db.execute(sql`INSERT INTO departments VALUES ('legacy','CONTOH Departemen lama')`);
    await expect(migrate(db)).rejects.toThrow('database lama tidak diubah');
    expect(await one(db, sql`SELECT id,name FROM departments`)).toEqual({ id: 'legacy', name: 'CONTOH Departemen lama' });
    expect(await one(db, sql`SELECT name FROM schema_migrations`)).toEqual({ name: '0001_mvp.sql' });
  } finally { await db.close(); }
});

it('menolak database yang memiliki tabel di skema lain', async () => {
  const { db } = emptyDatabase();
  try {
    await db.execute(sql`CREATE SCHEMA legacy_space`);
    await db.execute(sql`CREATE TABLE legacy_space.department (code text PRIMARY KEY)`);
    await db.execute(sql`INSERT INTO legacy_space.department VALUES ('CONTOH')`);
    await expect(migrate(db)).rejects.toThrow('database kosong');
    expect(await one(db, sql`SELECT code FROM legacy_space.department`)).toEqual({ code: 'CONTOH' });
    expect(await one(db, sql`SELECT to_regclass('public.schema_migrations') AS marker`)).toEqual({ marker: null });
  } finally { await db.close(); }
});

describe('MVP dengan PostgreSQL tertanam', () => {
  it('memfilter beberapa status asli sebelum paginasi dan menjaga cakupan outlet', async () => {
    const crew = await login('outlet-a', 'crew-a');
    const otherCrew = await login('outlet-b', 'crew-b');
    const ids: string[] = [];
    for (const cookie of [crew, crew, otherCrew]) {
      const result = await request('POST', '/tickets', cookie, basic, randomUUID());
      expectCode(result, 201);
      ids.push(result.json().id);
    }
    await env.db.execute(sql`UPDATE tickets SET status='assigned' WHERE public_id=${ids[1]}::uuid`);
    const filter = '/tickets?statuses=new,assigned&limit=1';
    const first = await request('GET', filter, crew);
    expectCode(first, 200);
    expect(first.json().items).toMatchObject([{ id: ids[1], status: 'assigned' }]);
    const second = await request('GET', filter + '&before=' + encodeURIComponent(first.json().next), crew);
    expectCode(second, 200);
    expect(second.json()).toMatchObject({ items: [{ id: ids[0], status: 'new' }], next: null });
    expect((await request('GET', '/tickets?status=assigned', crew)).json().items)
      .toMatchObject([{ id: ids[1] }]);
    expectCode(await request('GET', '/tickets?statuses=new,waiting', crew), 400);
  });
  it('memprovisikan akun office melalui admin dan menolak akses rekan satu departemen', async () => {
    const admin = await login('admin');
    const detail = { id: 'office-mvp-test', name: 'CONTOH Departemen Office' };
    expectCode(await request('PUT', '/admin/departments', admin, detail), 200);
    const employees = ['office-owner-test', 'office-peer-test'].map(id => ({
      id, email: id + '@contoh.invalid', displayName: 'CONTOH ' + id, role: 'office',
      departmentId: detail.id, password: syntheticCredentials().password,
    }));
    for (const employee of employees) expectCode(await request('PUT', '/admin/accounts', admin, employee), 200);
    const owner = await login(employees[0]!.id, undefined, employees[0]!.password);
    const peer = await login(employees[1]!.id, undefined, employees[1]!.password);
    const profile = await request('GET', '/me', owner);
    expect(profile.json()).toMatchObject({ department_id: detail.id, department_name: detail.name });
    expect((await request('GET', '/departments', owner)).json()).toEqual([detail]);
    expect((await request('GET', '/categories', owner)).json().map((item: { id: string }) => item.id).sort())
      .toEqual(['office-incident', 'office-request']);
    expectCode(await request('PUT', '/admin/accounts', peer, employees[0]), 403);
    expectCode(await request('POST', '/tickets', owner, basic, randomUUID()), 403);
    expectCode(await request('POST', '/tickets', owner, { ...basic, categoryId: 'office-incident', outletId: 'outlet-a' }, randomUUID()), 403);

    const uploaded = await upload(owner, undefined, 'photo');
    expectCode(uploaded.result, 201);
    const file = uploaded.result.json().id;
    const submitted = await request('POST', '/tickets', owner,
      { ...basic, categoryId: 'office-incident', departmentId: 'office', draftId: uploaded.draftId, attachmentIds: [file] }, randomUUID());
    expectCode(submitted, 201);
    const id = submitted.json().id;
    const ownDetail = await request('GET', '/tickets/' + id, owner);
    expectCode(ownDetail, 200);
    expect(ownDetail.json()).toMatchObject({ department_id: detail.id, department_name: detail.name, outlet_id: null });
    expect((await request('GET', '/tickets', peer)).json().items).toEqual([]);
    expectCode(await request('GET', '/tickets/' + id, peer), 404);
    expectCode(await request('GET', '/attachments/' + file + '/content', peer), 404);
    expectCode(await request('GET', '/attachments/' + file + '/content', owner), 200);

    const otherTicket = await request('POST', '/tickets', peer, { ...basic, categoryId: 'office-incident' }, randomUUID());
    expectCode(otherTicket, 201);
    await expect(env.db.execute(sql`INSERT INTO revision_evidence (ticket_id,revision,attachment_id)
      VALUES (${otherTicket.json().id}::uuid,1,${file}::uuid)`)).rejects.toMatchObject({ cause: { code: '23503' } });
    await expect(env.db.execute(sql`UPDATE tickets SET revision=99 WHERE public_id=${id}::uuid`))
      .rejects.toMatchObject({ cause: { code: '23503' } });
    await expect(env.db.execute(sql`UPDATE tickets SET outlet_id='outlet-a' WHERE public_id=${id}::uuid`))
      .rejects.toMatchObject({ cause: { code: '23514' } });
    await expect(env.db.execute(sql`DELETE FROM departments WHERE public_id=${detail.id}`))
      .rejects.toMatchObject({ cause: { code: '23503' } });
    await expect(env.db.execute(sql`DELETE FROM ticket_events WHERE ticket_id=${id}::uuid`))
      .rejects.toMatchObject({ cause: { code: 'P0001' } });
    await expect(env.db.execute(sql`TRUNCATE ticket_events`)).rejects.toMatchObject({ cause: { code: 'P0001' } });
    expect(await one(env.db, sql`SELECT data_type,is_identity FROM information_schema.columns
      WHERE table_name='tickets' AND column_name='id' AND table_schema=current_schema()`))
      .toEqual({ data_type: 'bigint', is_identity: 'YES' });
  });

  it('menahan akses sebelum PIN crew, memenuhi retry serentak, dan membatasi akses per outlet', async () => {
    const portal = await login('outlet-a');
    expectCode(await request('GET', '/tickets', portal), 403);
    const crew = await login('outlet-a', 'crew-a');
    const other = await login('outlet-b', 'crew-b');
    const key = randomUUID();
    const results = await Promise.all([request('POST', '/tickets', crew, basic, key), request('POST', '/tickets', crew, basic, key)]);
    for (const result of results) expectCode(result, 201);
    const id = results[0]!.json().id;
    expect(results[1]!.json().id).toBe(id);
    expectCode(await request('GET', '/tickets/' + id, other), 404);
    expectCode(await request('POST', '/tickets', crew, { ...basic, title: 'CONTOH lain' }, key), 409);
    expect(await one(env.db, sql`SELECT count(*)::int AS count FROM ticket_events WHERE ticket_id=${id}::uuid`)).toEqual({ count: 1 });
    const foreign = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { origin: 'https://outside.invalid', cookie: crew } });
    expectCode(foreign, 403);
  });

  it('menjaga foto privat, memvalidasi isi, dan mengecek tiket lain berstatus Perlu Perbaikan', async () => {
    const crew = await login('outlet-a', 'crew-a');
    const other = await login('outlet-b', 'crew-b');
    const sup = await login('it-supervisor');
    const agent = await login('agent');
    const invalid = await upload(crew, undefined, 'void', Buffer.from('bukan foto'));
    expectCode(invalid.result, 400);
    const form = voidForm('SM501', 'shopeefood');
    expectCode(await request('POST', '/tickets', crew, form, randomUUID()), 400);
    const uploaded = await upload(crew);
    expectCode(uploaded.result, 201);
    const attachment = uploaded.result.json().id as string;
    const submit = await request('POST', '/tickets', crew,
      { ...form, draftId: uploaded.draftId, attachmentIds: [attachment] }, randomUUID());
    expectCode(submit, 201);
    expect(submit.json().status).toBe('new');
    const { id } = submit.json();
    const byTransaction = await request('GET', '/tickets?q=SM501', agent);
    expectCode(byTransaction, 200);
    expect(byTransaction.json().items).toEqual([expect.objectContaining({ id })]);
    expectCode(await request('GET', `/attachments/${attachment}/content`, other), 404);
    const read = await request('GET', `/attachments/${attachment}/content`, crew);
    expectCode(read, 200);
    expect(read.rawPayload.equals(png)).toBe(true);
    expectCode(await sendImage(other, `/tickets/${id}/attachments`), 404);
    const additional = await sendImage(crew, `/tickets/${id}/attachments`);
    expectCode(additional, 201);
    const detail = await request('GET', `/tickets/${id}`, crew);
    expect(detail.json().attachments).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: additional.json().id, slot: 'photo', supplemental: true }),
      expect.objectContaining({ id: attachment, slot: 'void', supplemental: false }),
    ]));
    const assigned = await request('POST', `/tickets/${id}/assignments`, sup, { assigneeId: 'agent', version: 1 });
    expectCode(assigned, 200);
    expectCode(await request('POST', `/tickets/${id}/pos/reviews`, agent, { action: 'return', version: 2, reason: 'CONTOH bukti perlu diperbaiki' }), 200);
    const waiting = await request('GET', '/tickets?statuses=approval_pending,waiting_reporter,waiting_parts,waiting_vendor,needs_correction&q=SM501', crew);
    expectCode(waiting, 200);
    expect(waiting.json().items).toMatchObject([{ id, status: 'needs_correction' }]);
    const cross = await request('POST', '/tickets/duplicate-check', other, { replacementNo: 'SM501' });
    expectCode(cross, 200);
    expect(cross.json()).toEqual({ duplicateWarning: true });
    const self = await request('POST', '/tickets/duplicate-check', crew, { voidNo: 'SM501', ticketId: id });
    expect(self.json()).toEqual({ duplicateWarning: false });
    const corrected = await upload(crew, id);
    expectCode(corrected.result, 201);
    const input = { title: form.title, description: 'CONTOH revisi', pos: form.pos, draftId: corrected.draftId,
      attachmentIds: [corrected.result.json().id], version: 3 };
    const retryKey = randomUUID();
    const revisions = await Promise.all([
      request('POST', `/tickets/${id}/pos/resubmissions`, crew, input, retryKey),
      request('POST', `/tickets/${id}/pos/resubmissions`, crew, input, retryKey),
    ]);
    for (const result of revisions) { expectCode(result, 200); expect(result.json().revision).toBe(2); }
    expect(await one(env.db, sql`SELECT count(*)::int AS count FROM ticket_revisions WHERE ticket_id=${id}::uuid`)).toEqual({ count: 2 });
    expect(await one(env.db, sql`SELECT count(*)::int AS count FROM ticket_events
      WHERE ticket_id=${id}::uuid AND event_type='resubmitted'`)).toEqual({ count: 1 });
  });

  it('mengalihkan approval yang macet tanpa auto-approve dan menghentikan job setelah keputusan', async () => {
    const crew = await login('outlet-a', 'crew-a');
    const sa = await login('sa-a');
    const backup = await login('sa-cadangan');
    const other = await login('sa-b');
    const result = await request('POST', '/tickets', crew, { ...basic, categoryId: 'menu-close',
      pos: { pic: 'CONTOH Crew', happenedAt: new Date(Date.now() - 60000).toISOString(), menuScope: 'online' },
    }, randomUUID());
    expectCode(result, 201);
    expect(result.json().status).toBe('approval_pending');
    const approval = (await request('GET', '/approvals', sa)).json().find((item: { ticket_id: string }) => item.ticket_id === result.json().id);
    expect(approval.assigned_to).toBe('sa-a');
    expectCode(await request('POST', `/approvals/${approval.id}/decisions`, other, { decision: 'approve', version: 1 }), 404);
    const baseline = Date.now();
    for (const minute of [31, 61, 121, 242]) await processDue(env.db, new Date(baseline + minute * 60000));
    const waiting = (await request('GET', '/approvals', backup)).json().find((item: { id: string }) => item.id === approval.id);
    expect(waiting.assigned_to).toBe('sa-cadangan');
    expectCode(await request('POST', `/approvals/${approval.id}/decisions`, sa, { decision: 'approve', version: 1 }), 403);
    expectCode(await request('POST', `/approvals/${approval.id}/decisions`, backup, { decision: 'reject', version: 1 }), 400);
    expectCode(await request('POST', `/approvals/${approval.id}/decisions`, backup, { decision: 'approve', version: 1 }), 200);
    await processDue(env.db, new Date(baseline + 600 * 60000));
    const ticket = await request('GET', '/tickets/' + result.json().id, crew);
    expect(ticket.json().status).toBe('new');
    const mail: string[] = [];
    for (let cycle = 0; cycle < 3; cycle++) {
      await deliverDue(env.db, async (_email, message) => { mail.push(message); });
    }
    expect(mail).toContain(`${result.json().number} · Keputusan approval tersedia.`);
  });

  it('melindungi tindakan SO dan tidak menutup tiket setelah dikembalikan ke Diproses', async () => {
    const crew = await login('outlet-a', 'crew-a');
    const sup = await login('it-supervisor');
    const agent = await login('agent');
    const submission = await request('POST', '/tickets', crew, basic, randomUUID());
    expectCode(submission, 201);
    const id = submission.json().id;
    expectCode(await request('POST', `/tickets/${id}/assignments`, sup, { version: 1, assigneeId: 'agent' }), 200);
    expectCode(await transition(agent, id, 'start', 2), 200);
    expectCode(await transition(agent, id, 'resolve', 3, { solution: 'CONTOH Ganti konektor' }), 200);
    expectCode(await transition(crew, id, 'confirm', 4), 403);
    expectCode(await request('POST', '/auth/outlet/verify-supervisor', crew,
      { identityId: 'so-demo', pin: env.credentials.crewPin, action: 'unresolved', ticketId: id, version: 4 }), 403);
    const setup = { identityId: 'so-demo', pin: env.credentials.soPin, action: 'unresolved', ticketId: id, version: 4 };
    const first = await request('POST', '/auth/outlet/verify-supervisor', crew, setup);
    expect(first.json()).toEqual({ pinChangeRequired: true });
    const verification = await request('POST', '/auth/outlet/verify-supervisor', crew, { ...setup, newPin: env.credentials.crewPin });
    expectCode(verification, 200);
    expectCode(await transition(crew, id, 'unresolved', 4, { reason: 'CONTOH belum dicetak', soVerification: verification.json().verification }), 200);
    await processDue(env.db, new Date(Date.now() + 5 * 86400000));
    expect((await request('GET', '/tickets/' + id, crew)).json().status).toBe('processing');
    expectCode(await transition(agent, id, 'resolve', 5, { solution: 'CONTOH Ganti printer' }), 200);
    const next = await request('POST', '/auth/outlet/verify-supervisor', crew,
      { identityId: 'so-demo', pin: env.credentials.crewPin, action: 'confirm', ticketId: id, version: 6 });
    expectCode(next, 200);
    expectCode(await transition(crew, id, 'confirm', 6, { soVerification: next.json().verification }), 200);
    expect((await request('GET', '/tickets/' + id, crew)).json().status).toBe('closed');
  });

  it('mempertahankan bukti yang ditahan lalu menghapus berkas kedaluwarsa dengan audit', async () => {
    const crew = await login('outlet-a', 'crew-a');
    const other = await login('outlet-b', 'crew-b');
    const admin = await login('admin');
    const uploaded = await upload(crew);
    expectCode(uploaded.result, 201);
    const attachment = uploaded.result.json().id as string;
    const created = await request('POST', '/tickets', crew, { ...voidForm('SM911', 'shopeefood'),
      draftId: uploaded.draftId, attachmentIds: [attachment] }, randomUUID());
    expectCode(created, 201);
    const id = created.json().id;
    expectCode(await transition(crew, id, 'cancel', 1, { reason: 'CONTOH batal' }), 200);
    expectCode(await request('PUT', `/admin/tickets/${id}/evidence-hold`, crew, { hold: true, reason: 'CONTOH' }), 403);
    expectCode(await request('PUT', `/admin/tickets/${id}/evidence-hold`, admin, { hold: true, reason: 'CONTOH sengketa' }), 200);
    const future = new Date(Date.now() + 200 * 86400000);
    expect(await expireEvidence(env.db, diskStorage(directory), true, future)).toBe(0);
    expectCode(await request('GET', `/attachments/${attachment}/content`, crew), 200);
    expectCode(await request('PUT', `/admin/tickets/${id}/evidence-hold`, admin, { hold: false, reason: 'CONTOH selesai' }), 200);
    expect(await expireEvidence(env.db, diskStorage(directory), false, future)).toBe(0);
    expectCode(await request('GET', `/attachments/${attachment}/content`, crew), 200);
    expect(await expireEvidence(env.db, diskStorage(directory), true, future)).toBe(0);
    expectCode(await request('GET', `/attachments/${attachment}/content`, crew), 410);
    expectCode(await request('GET', `/attachments/${attachment}/content`, other), 404);
    expect(await one(env.db, sql`SELECT count(*)::int AS count FROM ticket_events
      WHERE ticket_id=${id}::uuid AND event_type='evidence_expired'`)).toEqual({ count: 1 });
  });
});
