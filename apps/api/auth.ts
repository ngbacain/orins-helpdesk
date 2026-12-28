import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isIP } from 'node:net';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { one, rows, type Database, type Executor } from '../../db/database.js';
import { idSchema, uid, type Role } from '../../packages/contracts.js';
import { digest, hashCredential, matchCredential, token } from './credentials.js';
import { ensure } from './errors.js';

const cookieName = 'orins_session';
const pinSchema = z.string().regex(/^\d{6,12}$/);
const sessionSeconds = 8 * 60 * 60;
export const soActions = ['confirm', 'unresolved', 'cancel', 'reopen'] as const;

export interface Actor {
  id: string;
  role: Role;
  display_name: string;
  email: string;
  outlet_id: string | null;
  department_id: string | null;
  department_name: string | null;
  crew_id: string | null;
  crew_name: string | null;
  identity_role: 'crew' | 'so' | null;
  pin_change_required: boolean;
  session: string;
  areas: string[];
  teams: string[];
}

export function actorKey(actor: Actor) {
  return actor.crew_id ? `outlet:${actor.outlet_id}:${actor.crew_id}` : `account:${actor.id}`;
}

export function activeActor(actor: Actor) {
  ensure(actor.role !== 'outlet' || actor.crew_id, 403, 'Pilih identitas crew terlebih dahulu');
  ensure(!actor.pin_change_required, 403, 'Ganti PIN awal Supervisor Outlet');
}

export function internalActor(actor: Actor) {
  return actor.role === 'agent' || actor.role === 'it_supervisor';
}

function clientIp(request: FastifyRequest) {
  return isIP(request.ip) ? request.ip : request.socket.remoteAddress ?? 'unknown';
}

export async function rateLimitIdentity(db: Executor, request: FastifyRequest) {
  const cookie = request.cookies[cookieName];
  if (cookie && /^[\w-]{43}$/.test(cookie)) {
    const session = digest(cookie);
    const authenticated = await one(db, sql`SELECT 1 FROM sessions s JOIN accounts a ON a.public_id=s.account_id
      WHERE s.token_hash=${session} AND s.expires_at>now() AND a.enabled`);
    if (authenticated) return 'session:' + session;
  }
  return 'ip:' + clientIp(request);
}

export async function currentActor(db: Executor, request: FastifyRequest): Promise<Actor> {
  const cookie = request.cookies[cookieName];
  ensure(cookie && cookie.length < 100, 401, 'Masuk terlebih dahulu');
  const session = digest(cookie);
  const actor = await one<Omit<Actor, 'session' | 'areas' | 'teams'>>(db, sql`
    SELECT a.public_id AS id,a.role,a.display_name,a.email,a.outlet_id,a.department_id,d.name AS department_name,
      i.public_id AS crew_id,i.display_name AS crew_name,
      CASE WHEN i.public_id IS NOT NULL THEN s.identity_role END AS identity_role,
      coalesce(s.identity_role='so' AND i.pin_change_required,false) AS pin_change_required
    FROM sessions s JOIN accounts a ON a.public_id=s.account_id
    LEFT JOIN departments d ON d.public_id=a.department_id
    LEFT JOIN outlet_roles r ON r.identity_id=s.crew_id AND r.outlet_id=a.outlet_id AND r.role=s.identity_role
      AND (r.valid_from IS NULL OR r.valid_from<=now()) AND (r.valid_until IS NULL OR r.valid_until>now())
    LEFT JOIN outlet_identities i ON i.public_id=r.identity_id AND i.enabled
    WHERE s.token_hash=${session} AND s.expires_at>now() AND a.enabled
  `);
  ensure(actor, 401, 'Sesi kedaluwarsa atau sudah dicabut');
  const areas = actor.role === 'sa'
    ? (await rows<{ area_id: string }>(db, sql`SELECT area_id FROM area_members WHERE account_id=${actor.id}`)).map(row => row.area_id)
    : [];
  const teams = internalActor({ ...actor, session, areas, teams: [] })
    ? (await rows<{ team_id: string }>(db, sql`SELECT team_id FROM team_members WHERE account_id=${actor.id}`)).map(row => row.team_id)
    : [];
  return { ...actor, session, areas, teams };
}

async function auditLogin(db: Executor, emailDigest: string, ip: string, outcome: 'accepted' | 'denied' | 'throttled') {
  await db.execute(sql`INSERT INTO login_audit (email_digest,client_ip,outcome) VALUES (${emailDigest},${ip},${outcome})`);
}

async function delayLogin(db: Executor, scope: string, emailDigest: string, ip: string, reply: FastifyReply) {
  const ipBucket = await one<{ attempts: number; remaining: number }>(db, sql`
    INSERT INTO login_throttles (scope,attempts,expires_at) VALUES (${'ip-login:' + ip},1,now()+interval '1 minute')
    ON CONFLICT(scope) DO UPDATE SET attempts=CASE WHEN login_throttles.expires_at<=now() THEN 1
      ELSE least(login_throttles.attempts+1,61) END,
      expires_at=CASE WHEN login_throttles.expires_at<=now() THEN excluded.expires_at ELSE login_throttles.expires_at END
    RETURNING attempts,ceil(extract(epoch from (expires_at-now())))::int AS remaining`);
  const scopeDelay = await one<{ remaining: number }>(db, sql`SELECT ceil(extract(epoch from (blocked_until-now())))::int AS remaining
    FROM login_throttles WHERE scope=${scope} AND expires_at>now() AND blocked_until>now()`);
  const seconds = Math.max(ipBucket && ipBucket.attempts > 60 ? ipBucket.remaining : 0, scopeDelay?.remaining ?? 0);
  if (seconds > 0) {
    await auditLogin(db, emailDigest, ip, 'throttled');
    reply.header('Retry-After', seconds);
    ensure(false, 429, 'Terlalu banyak percobaan. Coba lagi sebentar.');
  }
}

async function registerLoginFailure(db: Database, scope: string, emailDigest: string, ip: string) {
  await db.transaction(async tx => {
    await tx.execute(sql`INSERT INTO login_throttles AS t (scope,attempts,expires_at)
      VALUES (${scope},1,now()+interval '15 minutes')
      ON CONFLICT(scope) DO UPDATE SET attempts=CASE WHEN t.expires_at<=now() THEN 1 ELSE least(t.attempts+1,12) END,
      expires_at=excluded.expires_at,
      blocked_until=CASE WHEN t.expires_at>now() AND t.attempts>=2
        THEN now()+least(60,power(2,least(t.attempts-2,6))) * interval '1 second' ELSE NULL END`);
    await auditLogin(tx, emailDigest, ip, 'denied');
  });
}

async function replacePin(tx: Executor, actor: Actor, identity: string, previousHash: string, replacementHash: string) {
  const changed = await one(tx, sql`UPDATE outlet_identities SET pin_hash=${replacementHash},pin_change_required=false
    WHERE public_id=${identity} AND pin_hash=${previousHash} AND enabled RETURNING public_id`);
  ensure(changed, 409, 'PIN sudah berubah. Ulangi verifikasi.');
  await tx.execute(sql`UPDATE sessions SET crew_id=NULL WHERE crew_id=${identity} AND token_hash<>${actor.session}`);
  await tx.execute(sql`DELETE FROM so_verifications WHERE identity_id=${identity}`);
}

async function throttle(db: Executor, scope: string) {
  const entry = await one<{ attempts: number }>(db, sql`
    INSERT INTO login_throttles (scope,attempts,expires_at) VALUES (${scope},1,now()+interval '15 minutes')
    ON CONFLICT (scope) DO UPDATE SET
      attempts=CASE WHEN login_throttles.expires_at<=now() THEN 1 ELSE least(login_throttles.attempts+1,9) END,
      expires_at=CASE WHEN login_throttles.expires_at<=now() THEN excluded.expires_at ELSE login_throttles.expires_at END
    RETURNING attempts
  `);
  ensure(entry && entry.attempts <= 8, 429, 'Terlalu banyak percobaan. Coba lagi dalam 15 menit');
}

export async function consumeSo(db: Executor, actor: Actor, ticketId: string, version: number, action: string, proof?: string) {
  ensure(actor.role === 'outlet' && actor.outlet_id && proof, 403, 'Verifikasi PIN SO untuk tindakan ini');
  const verification = await one<{ identity_id: string }>(db, sql`
    DELETE FROM so_verifications v USING outlet_roles r, outlet_identities i
    WHERE v.token_hash=${digest(proof)} AND v.session_hash=${actor.session} AND v.outlet_id=${actor.outlet_id}
      AND v.ticket_id=${ticketId}::uuid AND v.ticket_version=${version} AND v.action=${action} AND v.expires_at>now()
      AND r.identity_id=v.identity_id AND r.outlet_id=v.outlet_id AND r.role='so'
      AND (r.valid_from IS NULL OR r.valid_from<=now()) AND (r.valid_until IS NULL OR r.valid_until>now())
      AND i.public_id=r.identity_id AND i.enabled AND NOT i.pin_change_required
    RETURNING v.identity_id
  `);
  ensure(verification, 403, 'Verifikasi SO tidak berlaku');
  return `outlet:${actor.outlet_id}:${verification.identity_id}`;
}

export function authRoutes(app: FastifyInstance, db: Database) {
  app.post('/auth/login', async (request, reply) => {
    const { email, password } = z.object({
      email: z.email().max(254).transform(value => value.toLowerCase()), password: z.string().min(1).max(256),
    }).parse(request.body);
    const emailDigest = digest(email);
    const ip = clientIp(request);
    const scope = `login:${emailDigest}:${ip}`;
    await delayLogin(db, scope, emailDigest, ip, reply);
    const account = await one<{ id: string; password_hash: string }>(db,
      sql`SELECT public_id AS id,password_hash FROM accounts WHERE email=${email} AND enabled`);
    const matches = await matchCredential(password, account?.password_hash);
    if (!account || !matches) {
      await registerLoginFailure(db, scope, emailDigest, ip);
      ensure(false, 401, 'Email atau kredensial salah');
    }
    const cookie = token();
    await db.transaction(async tx => {
      if (request.cookies[cookieName]) {
        await tx.execute(sql`DELETE FROM sessions WHERE token_hash=${digest(request.cookies[cookieName]!)}`);
      }
      await tx.execute(sql`DELETE FROM login_throttles WHERE scope=${scope}`);
      await auditLogin(tx, emailDigest, ip, 'accepted');
      await tx.execute(sql`INSERT INTO sessions (token_hash,account_id,expires_at)
        VALUES (${digest(cookie)},${account.id},now()+${sessionSeconds}*interval '1 second')`);
    });
    reply.setCookie(cookieName, cookie, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: sessionSeconds });
    return { ok: true };
  });
  app.get('/me', async request => {
    const { id, role, display_name, email, outlet_id, department_id, department_name, crew_id, crew_name, identity_role, pin_change_required, areas, teams } = await currentActor(db, request);
    return { id, role, display_name, email, outlet_id, department_id, department_name, crew_id, crew_name, identity_role, pin_change_required, areas, teams };
  });
  app.get('/auth/outlet/identities', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'outlet', 403, 'Khusus akun outlet');
    return rows(db, sql`SELECT i.public_id AS id,i.display_name,r.role FROM outlet_roles r JOIN outlet_identities i ON i.public_id=r.identity_id
      WHERE r.outlet_id=${actor.outlet_id} AND i.enabled
      AND (r.valid_from IS NULL OR r.valid_from<=now()) AND (r.valid_until IS NULL OR r.valid_until>now())
      ORDER BY i.display_name`);
  });
  app.post('/auth/outlet/identify', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'outlet', 403, 'Khusus akun outlet');
    const { identityId, pin, role } = z.object({ identityId: idSchema, pin: pinSchema,
      role: z.enum(['crew', 'so']).default('crew') }).parse(request.body);
    const scope = `outlet-pin:${actor.outlet_id}:${identityId}:${clientIp(request)}`;
    await throttle(db, scope);
    const identity = await one<{ pin_hash: string; pin_change_required: boolean }>(db, sql`SELECT i.pin_hash,i.pin_change_required FROM outlet_roles r
      JOIN outlet_identities i ON i.public_id=r.identity_id WHERE i.enabled AND r.role=${role}
      AND r.outlet_id=${actor.outlet_id} AND i.public_id=${identityId}
      AND (r.valid_from IS NULL OR r.valid_from<=now()) AND (r.valid_until IS NULL OR r.valid_until>now())`);
    ensure(await matchCredential(pin, identity?.pin_hash), 403, 'PIN atau identitas outlet salah');
    await db.transaction(async tx => {
      await tx.execute(sql`UPDATE sessions SET crew_id=${identityId},identity_role=${role} WHERE token_hash=${actor.session}`);
      await tx.execute(sql`DELETE FROM so_verifications WHERE session_hash=${actor.session}`);
      await tx.execute(sql`DELETE FROM login_throttles WHERE scope=${scope}`);
    });
    return { ok: true, pinChangeRequired: role === 'so' && identity?.pin_change_required === true };
  });
  app.post('/auth/outlet/verify-supervisor', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'outlet', 403, 'Khusus akun outlet');
    const body = z.object({ identityId: idSchema, pin: pinSchema, newPin: pinSchema.optional(), ticketId: uid,
      version: z.number().int().positive(), action: z.enum(soActions) }).parse(request.body);
    const scope = `outlet-pin:${actor.outlet_id}:${body.identityId}:${clientIp(request)}`;
    await throttle(db, scope);
    const candidate = await one<{ pin_hash: string; pin_change_required: boolean }>(db, sql`SELECT i.pin_hash,i.pin_change_required FROM outlet_roles r
      JOIN outlet_identities i ON i.public_id=r.identity_id JOIN tickets t ON t.outlet_id=r.outlet_id
      WHERE i.enabled AND r.role='so' AND r.outlet_id=${actor.outlet_id} AND i.public_id=${body.identityId}
      AND t.public_id=${body.ticketId}::uuid AND t.version=${body.version}
      AND (r.valid_from IS NULL OR r.valid_from<=now()) AND (r.valid_until IS NULL OR r.valid_until>now())`);
    ensure(candidate && await matchCredential(body.pin, candidate.pin_hash), 403, 'Identitas, PIN SO, atau sasaran tidak berlaku');
    if (candidate.pin_change_required && !body.newPin) return { pinChangeRequired: true };
    if (body.newPin) ensure(candidate.pin_change_required && body.newPin !== body.pin, 400, 'Gunakan PIN baru yang berbeda dari PIN awal');
    const replacement = body.newPin ? await hashCredential(body.newPin) : undefined;
    const verification = token();
    await db.transaction(async tx => {
      if (replacement) await replacePin(tx, actor, body.identityId, candidate.pin_hash, replacement);
      await tx.execute(sql`INSERT INTO so_verifications (token_hash,session_hash,identity_id,outlet_id,ticket_id,action,ticket_version,expires_at)
        VALUES (${digest(verification)},${actor.session},
        ${body.identityId},${actor.outlet_id},${body.ticketId}::uuid,${body.action},${body.version},now()+interval '2 minutes')`);
      await tx.execute(sql`DELETE FROM login_throttles WHERE scope=${scope}`);
    });
    return { verification };
  });
  app.post('/auth/password', async request => {
    const actor = await currentActor(db, request);
    if (actor.role === 'outlet') {
      activeActor(actor);
      ensure(actor.identity_role === 'so', 403, 'Perubahan kata sandi outlet memerlukan Supervisor Outlet');
    }
    const body = z.object({ currentPassword: z.string().min(1).max(256), newPassword: z.string().min(12).max(256) }).parse(request.body);
    ensure(body.currentPassword !== body.newPassword, 400, 'Pilih kata sandi baru yang berbeda');
    const scope = `self-password:${actor.id}:${clientIp(request)}`;
    await throttle(db, scope);
    const account = await one<{ password_hash: string }>(db, sql`SELECT password_hash FROM accounts WHERE public_id=${actor.id} AND enabled`);
    ensure(account && await matchCredential(body.currentPassword, account.password_hash), 403, 'Kata sandi saat ini salah');
    const hash = await hashCredential(body.newPassword);
    await db.transaction(async tx => {
      const changed = await one(tx, sql`UPDATE accounts SET password_hash=${hash} WHERE public_id=${actor.id}
        AND password_hash=${account.password_hash} AND enabled RETURNING public_id`);
      ensure(changed, 409, 'Kata sandi sudah berubah. Masuk kembali.');
      await tx.execute(sql`DELETE FROM sessions WHERE account_id=${actor.id}`);
      await tx.execute(sql`DELETE FROM login_throttles WHERE scope=${scope}`);
    });
    return { ok: true };
  });
  app.post('/auth/outlet/pin', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'outlet' && actor.crew_id, 403, 'Pilih identitas outlet');
    const identity = actor.crew_id;
    const { currentPin, newPin } = z.object({ currentPin: pinSchema, newPin: pinSchema }).parse(request.body);
    ensure(currentPin !== newPin, 400, 'Pilih PIN baru yang berbeda');
    const scope = `outlet-pin:${actor.outlet_id}:${identity}:${clientIp(request)}`;
    await throttle(db, scope);
    const saved = await one<{ pin_hash: string }>(db, sql`SELECT pin_hash FROM outlet_identities WHERE public_id=${identity} AND enabled`);
    ensure(saved && await matchCredential(currentPin, saved.pin_hash), 403, 'PIN saat ini salah');
    const hash = await hashCredential(newPin);
    await db.transaction(async tx => {
      await replacePin(tx, actor, identity, saved.pin_hash, hash);
      await tx.execute(sql`DELETE FROM login_throttles WHERE scope=${scope}`);
    });
    return { ok: true };
  });
  app.post('/auth/logout', async (request, reply) => {
    const cookie = request.cookies[cookieName];
    if (cookie) await db.execute(sql`DELETE FROM sessions WHERE token_hash=${digest(cookie)}`);
    reply.clearCookie(cookieName, { path: '/' });
    return { ok: true };
  });
}
