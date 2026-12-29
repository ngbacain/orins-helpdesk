import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { createApp } from '../../apps/api/app.js';
import { diskStorage } from '../../apps/api/storage.js';
import { deliverDue, processDue } from '../../apps/worker/jobs.js';
import { migrate, one } from '../../db/database.js';
import { fixture, syntheticCredentials } from '../support/fixture.js';

let app: FastifyInstance;
let env: Awaited<ReturnType<typeof fixture>>;
let directory: string;

beforeAll(async () => {
  vi.stubEnv('TRUSTED_PROXY_ADDRESSES', '127.0.0.1');
  env = await fixture();
  directory = await mkdtemp(join(tmpdir(), 'orins-release-'));
  app = await createApp(env.db, diskStorage(directory));
});
afterAll(async () => {
  await app?.close();
  await env?.db.close();
  if (directory) await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function request(method: InjectOptions['method'], path: string, cookie?: string, payload?: object) {
  return app.inject({ method, url: '/api/v1' + path, payload, remoteAddress: '192.0.2.78',
    headers: { ...(cookie ? { cookie } : {}), 'idempotency-key': randomUUID() } });
}
function status(result: { statusCode: number; body: string }, expected: number) {
  expect(result.statusCode, result.body).toBe(expected);
}
async function login(id: string, identity?: string, pin?: string) {
  const result = await request('POST', '/auth/login', undefined, { email: id + '@contoh.invalid', password: env.credentials.password });
  status(result, 200);
  const cookie = result.cookies[0]!.name + '=' + result.cookies[0]!.value;
  if (identity) status(await request('POST', '/auth/outlet/identify', cookie,
    { identityId: identity, pin: pin ?? env.credentials.crewPin, role: identity.startsWith('so') ? 'so' : 'crew' }), 200);
  return cookie;
}
const incident = { categoryId: 'outlet-incident', title: 'CONTOH jaringan', description: 'CONTOH internet mati', contact: 'CONTOH PIC' };
const menu = { ...incident, categoryId: 'menu-close', pos: {
  pic: 'CONTOH PIC', happenedAt: '2025-10-10T08:00:00+07:00', menuScope: 'all',
} };

it('A1 memberi notifikasi bernomor dan tautan ke tim IT, assignee, dan outlet', async () => {
  const crew = await login('outlet-a', 'crew-a');
  const supervisor = await login('it-supervisor');
  const agent = await login('agent');
  const submitted = await request('POST', '/tickets', crew, incident);
  status(submitted, 201);
  const ticket = submitted.json();
  for (const recipient of [supervisor, agent]) {
    expect((await request('GET', '/notifications', recipient)).json()).toEqual(expect.arrayContaining([
      expect.objectContaining({ ticket_id: ticket.id, href: '/tickets/' + ticket.id, message: expect.stringContaining(ticket.number) }),
    ]));
  }
  status(await request('GET', '/notifications/unread-count', agent), 200);
  status(await request('POST', `/tickets/${ticket.id}/assignments`, supervisor, { assigneeId: 'agent', version: 1 }), 200);
  status(await request('POST', `/tickets/${ticket.id}/comments`, crew, { body: 'CONTOH tambahan' }), 201);
  expect((await request('GET', '/notifications', agent)).json()).toEqual(expect.arrayContaining([
    expect.objectContaining({ ticket_id: ticket.id, message: expect.stringMatching(/komentar/i) }),
  ]));
  status(await request('POST', `/tickets/${ticket.id}/transitions`, agent, { action: 'start', version: 2 }), 200);
  status(await request('POST', `/tickets/${ticket.id}/transitions`, agent,
    { action: 'resolve', version: 3, solution: 'CONTOH selesai' }), 200);
  const admin = await login('admin');
  status(await request('PUT', '/admin/outlet-identities', admin, { id: 'so-alert', displayName: 'CONTOH SO Notifikasi', pin: env.credentials.soPin }), 200);
  status(await request('PUT', '/admin/outlet-roles', admin, { identityId: 'so-alert', outletId: 'outlet-a', role: 'so' }), 200);
  const so = await login('outlet-a', 'so-alert', env.credentials.soPin);
  status(await request('POST', '/auth/outlet/pin', so, { currentPin: env.credentials.soPin, newPin: env.credentials.crewPin }), 200);
  expect((await request('GET', '/notifications', so)).json()).toEqual(expect.arrayContaining([
    expect.objectContaining({ ticket_id: ticket.id, message: expect.stringMatching(/selesai/i) }),
  ]));
});

it('A2 mengalihkan saat SA utama nonaktif dan memberi tahu admin jika rute kosong', async () => {
  await env.db.execute(sql`UPDATE accounts SET enabled=false WHERE public_id='sa-a'`);
  try {
    const crew = await login('outlet-a', 'crew-a');
    const admin = await login('admin');
    const submitted = await request('POST', '/tickets', crew, menu);
    status(submitted, 201);
    const approvals = (await request('GET', '/approvals', admin)).json();
    const first = approvals.find((value: { ticket_id: string }) => value.ticket_id === submitted.json().id);
    expect(first.assigned_to).toBe('sa-cadangan');

    const outletB = await login('outlet-b', 'crew-b');
    await env.db.execute(sql`DELETE FROM approval_routes WHERE area_id='area-b'`);
    const waiting = await request('POST', '/tickets', outletB, menu);
    status(waiting, 201);
    const waitingId = waiting.json().id;
    expect((await request('GET', '/notifications', admin)).json()).toEqual(expect.arrayContaining([
      expect.objectContaining({ ticket_id: waitingId }),
    ]));
    const waitingApproval = (await request('GET', '/approvals', admin)).json().find(
      (value: { ticket_id: string }) => value.ticket_id === waitingId);
    status(await request('POST', `/approvals/${waitingApproval.id}/assignments`, admin,
      { assigneeId: 'sa-cadangan', reason: 'CONTOH lintas area' }), 400);
    status(await request('POST', `/approvals/${waitingApproval.id}/assignments`, admin,
      { assigneeId: 'sa-b', reason: 'CONTOH penugasan' }), 200);
    const next = await request('POST', '/tickets', outletB, menu);
    status(next, 201);
    status(await request('PUT', '/admin/approval-routes', admin,
      { areaId: 'area-b', primaryId: 'sa-b', escalationId: 'admin' }), 200);
    await processDue(env.db, new Date(Date.now() + 60000));
    expect(await one(env.db, sql`SELECT assigned_to FROM approval_steps WHERE ticket_id=${next.json().id}::uuid`))
      .toEqual({ assigned_to: 'sa-b' });
  } finally {
    await env.db.execute(sql`UPDATE accounts SET enabled=true WHERE public_id='sa-a'`);
    await env.db.execute(sql`INSERT INTO approval_routes (area_id,primary_id,escalation_id) VALUES ('area-b','sa-b','admin') ON CONFLICT DO NOTHING`);
  }
});

it('A4 mempercayai X-Forwarded-For hanya dari proxy yang diizinkan dan membatasi per sesi', async () => {
  const hit = (remoteAddress: string, forwarded: string, cookie?: string) => app.inject({
    url: '/api/v1/health', remoteAddress, headers: { 'x-forwarded-for': forwarded, ...(cookie ? { cookie } : {}) },
  });
  for (let n = 1; n <= 181; n++) status(await hit('127.0.0.1', '198.51.100.' + n), 200);
  const [first, second] = await Promise.all([login('agent'), login('it-supervisor')]);
  for (let n = 1; n <= 181; n++) {
    status(await hit('203.0.113.20', '198.51.100.' + n, first), n <= 180 ? 200 : 429);
  }
  status(await hit('203.0.113.20', '198.51.100.2', second), 200);
  for (let n = 1; n <= 181; n++) status(await hit('203.0.113.21', '198.51.100.' + n, 'orins_session=not-a-session'),
    n <= 180 ? 200 : 429);
});

it('A5 percobaan sandi dari IP lain tidak bisa mengunci outlet', async () => {
  const pass = (ip: string, password: string) => app.inject({ method: 'POST', url: '/api/v1/auth/login', remoteAddress: ip,
    payload: { email: 'outlet-b@contoh.invalid', password } });
  for (let n = 0; n < 8; n++) {
    expect([401, 429]).toContain((await pass('203.0.113.110', 'CONTOH password salah')).statusCode);
  }
  const blocked = await pass('203.0.113.110', 'CONTOH password salah');
  status(blocked, 429);
  expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  status(await pass('203.0.113.111', env.credentials.password), 200);
  expect(await one(env.db, sql`SELECT count(*)::int AS count FROM login_audit WHERE outcome='denied'`))
    .toEqual({ count: expect.any(Number) });
});

it('A6 detail dan pencarian tetap tersaring sesuai cakupan IT', async () => {
  const crew = await login('outlet-a', 'crew-a');
  const supervisor = await login('it-supervisor');
  const agent = await login('agent');
  const created = await request('POST', '/tickets', crew, incident);
  status(created, 201);
  const { id, number } = created.json();
  expect((await request('GET', `/tickets/${id}`, agent)).json()).toMatchObject({
    outlet_name: 'CONTOH Outlet A', reporter_name: 'CONTOH Crew A', category_name: 'CONTOH IT Outlet',
    team_name: 'CONTOH IT Ops', assignee_name: null, contact: incident.contact,
  });
  expect((await request('GET', `/tickets?q=${number}&outletId=outlet-a&assignment=unassigned`, agent)).json().items)
    .toEqual([expect.objectContaining({ id, reporter_name: 'CONTOH Crew A' })]);
  expect((await request('GET', `/tickets?q=${number}&outletId=outlet-b`, agent)).json().items).toEqual([]);
  expect((await request('GET', '/tickets?q=CONTOH%20Outlet%20A', agent)).json().items).toEqual(expect.arrayContaining([expect.objectContaining({ id })]));
  status(await request('POST', `/tickets/${id}/assignments`, supervisor, { assigneeId: 'agent', version: 1 }), 200);
  expect((await request('GET', `/tickets?q=${number}&assignment=mine`, agent)).json().items)
    .toEqual([expect.objectContaining({ id, assignee_name: 'CONTOH agent' })]);
});

it('daftar approval menampilkan pelapor hanya pada pengajuan dalam area SA', async () => {
  const crew = await login('outlet-a', 'crew-a');
  const submitted = await request('POST', '/tickets', crew, menu);
  status(submitted, 201);
  const ticketId = submitted.json().id;
  const areaA = await request('GET', '/approvals', await login('sa-a'));
  status(areaA, 200);
  expect(areaA.json()).toContainEqual(expect.objectContaining({ ticket_id: ticketId, reporter_name: 'CONTOH Crew A' }));
  const areaB = await request('GET', '/approvals', await login('sa-b'));
  status(areaB, 200);
  expect(areaB.json()).not.toContainEqual(expect.objectContaining({ ticket_id: ticketId }));
});

it('B6 pengguna dapat mengganti kredensial, dan SO harus mengganti PIN awal', async () => {
  const admin = await login('admin');
  const password = syntheticCredentials().password;
  status(await request('PUT', '/admin/accounts', admin, {
    id: 'office-credential', email: 'office-credential@contoh.invalid', displayName: 'CONTOH Office', role: 'office', departmentId: 'office',
    password: env.credentials.password,
  }), 200);
  const office = await login('office-credential');
  status(await request('POST', '/auth/password', office, { currentPassword: env.credentials.password, newPassword: password }), 200);
  status(await request('GET', '/me', office), 401);
  status(await request('POST', '/auth/login', undefined, { email: 'office-credential@contoh.invalid', password }), 200);
  const shared = await login('outlet-b');
  const so = await request('POST', '/auth/outlet/identify', shared,
    { identityId: 'so-demo', role: 'so', pin: env.credentials.soPin });
  status(so, 200);
  expect(so.json()).toMatchObject({ pinChangeRequired: true });
  status(await request('GET', '/tickets', shared), 403);
  const newPin = env.credentials.soPin === '840619' ? '840620' : '840619';
  status(await request('POST', '/auth/outlet/pin', shared, { currentPin: env.credentials.soPin, newPin }), 200);
  status(await request('GET', '/tickets', shared), 200);
});

it('B7 SMTP berjalan sesudah transaksi klaim ditutup', async () => {
  let transactionOpen = false;
  const tracked = { ...env.db, async transaction<T>(work: Parameters<typeof env.db.transaction<T>>[0]) {
    return env.db.transaction(async tx => {
      transactionOpen = true;
      try { return await work(tx); } finally { transactionOpen = false; }
    });
  } };
  const crew = await login('outlet-a', 'crew-a');
  status(await request('POST', '/tickets', crew, incident), 201);
  const observed: boolean[] = [];
  await deliverDue(tracked, async () => { observed.push(transactionOpen); });
  expect(observed.length).toBeGreaterThan(0);
  expect(observed.every(value => value === false)).toBe(true);
});

it('B8 menyajikan header proteksi', async () => {
  const response = await app.inject({ url: '/api/v1/health', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-proto': 'https' } });
  expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(response.headers['strict-transport-security']).toContain('max-age=');
});

it('B8 membatasi draft aktif per identitas', async () => {
  const crew = await login('outlet-b', 'crew-b');
  for (let n = 0; n < 5; n++) status(await request('POST', '/ticket-drafts', crew, {}), 201);
  status(await request('POST', '/ticket-drafts', crew, {}), 429);
});

it('migrasi ulang dan konkurensi submit menjaga idempotency dan nomor unik', async () => {
  const crew = await login('outlet-a', 'crew-a');
  const firstKey = randomUUID();
  const submit = (key: string) => app.inject({ method: 'POST', url: '/api/v1/tickets', payload: incident,
    headers: { cookie: crew, 'idempotency-key': key } });
  const repeated = await Promise.all(Array.from({ length: 10 }, () => submit(firstKey)));
  for (const result of repeated) status(result, 201);
  expect(new Set(repeated.map(result => result.json().id)).size).toBe(1);
  const distinct = await Promise.all(Array.from({ length: 20 }, () => submit(randomUUID())));
  for (const result of distinct) status(result, 201);
  expect(new Set(distinct.map(result => result.json().number)).size).toBe(20);
  await migrate(env.db);
  status(await request('GET', '/tickets/' + distinct[0]!.json().id, crew), 200);
});
