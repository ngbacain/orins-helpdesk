import type { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { one, rows, type Database } from '../../db/database.js';
import { approvalPolicy, categoryFields, idSchema, roles, ticketKinds, uid } from '../../packages/contracts.js';
import { activeActor, actorKey, currentActor, internalActor, type Actor } from './auth.js';
import { hashCredential } from './credentials.js';
import { ensure } from './errors.js';
import { audit, getTicket, workflowPolicy } from './ticket-data.js';

const name = z.string().trim().min(1).max(120);
const master = z.object({ id: idSchema, name });
const members = z.array(idSchema).max(100).refine(values => new Set(values).size === values.length);
const inboxScope = (actor: Actor) => sql`n.account_id=${actor.id}
  AND (n.outlet_identity_id IS NOT DISTINCT FROM ${actor.crew_id}::text OR (n.outlet_wide AND ${actor.crew_id}::text IS NOT NULL))
  AND (a.public_id IS NULL OR (a.status='pending' AND (NOT n.approval_assignee_only OR a.assigned_to=n.account_id)))`;

export function configurationRoutes(app: FastifyInstance, db: Database) {
  app.put('/admin/tickets/:id/evidence-hold', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'admin', 403, 'Khusus Super Admin');
    const { id } = z.object({ id: uid }).parse(request.params);
    const { hold, reason } = z.object({ hold: z.boolean(), reason: z.string().trim().min(1).max(2000) }).parse(request.body);
    await db.transaction(async tx => {
      await getTicket(tx, actor, id, true);
      await tx.execute(sql`UPDATE tickets SET evidence_hold=${hold} WHERE public_id=${id}::uuid`);
      await audit(tx, id, actorKey(actor), 'evidence_hold_changed', { hold, reason });
    });
    return { ok: true };
  });
  app.get('/outlets', async request => {
    const actor = await currentActor(db, request);
    return rows(db, sql`SELECT o.public_id AS id,o.name,o.area_id,a.name AS area_name FROM outlets o JOIN areas a ON a.public_id=o.area_id
      WHERE ${actor.role === 'outlet' ? sql`o.public_id=${actor.outlet_id}` : actor.role === 'sa'
          ? sql`EXISTS (SELECT 1 FROM area_members WHERE account_id=${actor.id} AND area_id=o.area_id)`
          : internalActor(actor) ? sql`EXISTS (
              SELECT 1 FROM tickets t JOIN team_members m ON m.team_id=t.team_id
              WHERE t.outlet_id=o.public_id AND m.account_id=${actor.id}
                AND t.status NOT IN ('approval_pending','approval_rejected')
            )` : sql`${actor.role === 'admin' || actor.role === 'management'}`} ORDER BY o.name`);
  });
  app.get('/departments', async request => {
    const actor = await currentActor(db, request);
    return rows(db, sql`SELECT public_id AS id,name FROM departments
      WHERE ${actor.role === 'admin'} OR public_id=${actor.department_id} ORDER BY name`);
  });
  app.get('/categories', async request => {
    const actor = await currentActor(db, request);
    const audience = actor.role === 'office' ? 'office' : ['outlet', 'sa'].includes(actor.role) ? 'outlet' : null;
    return rows(db, sql`SELECT public_id AS id,name,kind,default_priority,photo_required,form_fields,audience FROM categories
      WHERE enabled AND (${audience}::text IS NULL OR audience IN ('all',${audience})) ORDER BY name`);
  });
  app.get('/agents', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'it_supervisor', 403, 'Khusus Supervisor IT');
    return rows(db, sql`SELECT a.public_id AS id,a.display_name,m.team_id FROM accounts a JOIN team_members m ON m.account_id=a.public_id
      WHERE a.enabled AND a.role IN ('agent','it_supervisor') AND EXISTS
      (SELECT 1 FROM team_members own WHERE own.account_id=${actor.id} AND own.team_id=m.team_id) ORDER BY a.display_name`);
  });
  app.get('/notifications', async request => {
    const actor = await currentActor(db, request);
    activeActor(actor);
    return rows(db, sql`SELECT n.public_id AS id,n.ticket_id,n.message,'/tickets/' || n.ticket_id::text AS href,
      CASE WHEN n.outlet_wide THEN reads.read_at ELSE n.read_at END AS read_at,n.created_at FROM notifications n
      LEFT JOIN approval_steps a ON a.public_id=n.approval_id
      LEFT JOIN outlet_notification_reads reads ON reads.notification_id=n.public_id AND reads.identity_id=${actor.crew_id}
      WHERE ${inboxScope(actor)}
      ORDER BY n.created_at DESC LIMIT 100`);
  });
  app.get('/notifications/unread-count', async request => {
    const actor = await currentActor(db, request);
    activeActor(actor);
    return one<{ count: number }>(db, sql`SELECT count(*)::int AS count FROM notifications n
      LEFT JOIN approval_steps a ON a.public_id=n.approval_id
      LEFT JOIN outlet_notification_reads reads ON reads.notification_id=n.public_id AND reads.identity_id=${actor.crew_id}
      WHERE ${inboxScope(actor)} AND (CASE WHEN n.outlet_wide THEN reads.read_at ELSE n.read_at END) IS NULL`);
  });
  app.patch('/notifications/:id', async request => {
    const actor = await currentActor(db, request);
    const { id } = z.object({ id: uid }).parse(request.params);
    activeActor(actor);
    await db.transaction(async tx => {
      const item = await one<{ outlet_wide: boolean }>(tx, sql`SELECT n.outlet_wide FROM notifications n
        LEFT JOIN approval_steps a ON a.public_id=n.approval_id
        WHERE n.public_id=${id}::uuid AND ${inboxScope(actor)} FOR UPDATE OF n`);
      ensure(item, 404, 'Notifikasi tidak ditemukan');
      if (item.outlet_wide) {
        await tx.execute(sql`INSERT INTO outlet_notification_reads (notification_id,identity_id)
          VALUES (${id}::uuid,${actor.crew_id}) ON CONFLICT DO NOTHING`);
      } else await tx.execute(sql`UPDATE notifications SET read_at=coalesce(read_at,now()) WHERE public_id=${id}::uuid`);
    });
    return { ok: true };
  });

  const resources = ['areas', 'outlets', 'departments', 'teams', 'accounts', 'outlet-identities', 'outlet-roles',
    'categories', 'category-area-routes', 'approval-routes', 'approval-policy', 'workflow-policy'] as const;
  const resourceParams = z.object({ resource: z.enum(resources) });
  app.get('/admin/:resource', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'admin', 403, 'Khusus Super Admin');
    const { resource } = resourceParams.parse(request.params);
    const selects = {
      areas: sql`SELECT public_id AS id,name FROM areas ORDER BY public_id`,
      outlets: sql`SELECT public_id AS id,area_id,name FROM outlets ORDER BY public_id`,
      departments: sql`SELECT public_id AS id,name FROM departments ORDER BY public_id`,
      teams: sql`SELECT public_id AS id,name FROM teams ORDER BY public_id`,
      accounts: sql`SELECT a.public_id AS id,a.email,a.display_name,a.role,a.outlet_id,a.department_id,a.enabled,
        ARRAY(SELECT area_id FROM area_members WHERE account_id=a.public_id ORDER BY area_id) AS areas,
        ARRAY(SELECT team_id FROM team_members WHERE account_id=a.public_id ORDER BY team_id) AS teams FROM accounts a ORDER BY a.public_id`,
      'outlet-identities': sql`SELECT public_id AS id,display_name,enabled FROM outlet_identities ORDER BY public_id`,
      'outlet-roles': sql`SELECT * FROM outlet_roles ORDER BY outlet_id,identity_id`,
      categories: sql`SELECT public_id AS id,name,kind,team_id,default_priority,photo_required,enabled,form_fields,audience
        FROM categories ORDER BY public_id`,
      'category-area-routes': sql`SELECT * FROM category_area_routes ORDER BY category_id,area_id`,
      'approval-routes': sql`SELECT area_id,primary_id,substitute_id,escalation_id,substitute_from,substitute_until,primary_unavailable
        FROM approval_routes ORDER BY area_id`,
      'approval-policy': sql`SELECT value FROM settings WHERE name='approval_policy'`,
      'workflow-policy': sql`SELECT value FROM settings WHERE name='workflow_policy'`,
    };
    return rows(db, selects[resource]);
  });
  app.put('/admin/:resource', async request => {
    const actor = await currentActor(db, request);
    ensure(actor.role === 'admin', 403, 'Khusus Super Admin');
    const { resource } = resourceParams.parse(request.params);
    switch (resource) {
      case 'areas':
      case 'departments':
      case 'teams': {
        const body = master.parse(request.body);
        await db.execute(sql`INSERT INTO ${sql.identifier(resource)} (public_id,name) VALUES (${body.id},${body.name})
          ON CONFLICT(public_id) DO UPDATE SET name=excluded.name`);
        break;
      }
      case 'outlets': {
        const body = master.extend({ areaId: idSchema }).parse(request.body);
        await db.execute(sql`INSERT INTO outlets (public_id,area_id,name) VALUES (${body.id},${body.areaId},${body.name})
          ON CONFLICT(public_id) DO UPDATE SET name=excluded.name,area_id=excluded.area_id`);
        break;
      }
      case 'accounts': {
        const a = z.object({ id: idSchema, email: z.email().max(254).transform(email => email.toLowerCase()),
          displayName: name, role: z.enum(roles), outletId: idSchema.nullable().default(null),
          departmentId: idSchema.nullable().default(null), password: z.string().min(12).max(256).optional(),
          enabled: z.boolean().default(true), areas: members.default([]), teams: members.default([]) }).parse(request.body);
        ensure(a.id !== actor.id || (a.role === 'admin' && a.enabled), 400, 'Pertahankan akses akun admin saat ini');
        ensure((a.role === 'outlet') === Boolean(a.outletId) && (a.role === 'office') === Boolean(a.departmentId),
          400, 'Cakupan akun tidak sesuai role');
        ensure(a.role === 'sa' || !a.areas.length, 400, 'Cakupan area hanya untuk SA');
        ensure(['agent', 'it_supervisor'].includes(a.role) || !a.teams.length, 400, 'Cakupan tim hanya untuk petugas IT');
        const hash = a.password ? await hashCredential(a.password) : null;
        await db.transaction(async tx => {
          const previous = await one<{ password_hash: string; outlet_id: string | null; department_id: string | null; role: string }>(tx,
            sql`SELECT password_hash,outlet_id,department_id,role FROM accounts WHERE public_id=${a.id} FOR UPDATE`);
          ensure(hash || previous, 400, 'Password akun baru wajib');
          await tx.execute(sql`INSERT INTO accounts (public_id,email,display_name,password_hash,role,outlet_id,department_id,enabled)
            VALUES (${a.id},${a.email},${a.displayName},
            ${hash ?? previous!.password_hash},${a.role},${a.outletId},${a.departmentId},${a.enabled})
            ON CONFLICT(public_id) DO UPDATE SET email=excluded.email,display_name=excluded.display_name,password_hash=excluded.password_hash,
            role=excluded.role,outlet_id=excluded.outlet_id,department_id=excluded.department_id,enabled=excluded.enabled`);
          await tx.execute(sql`DELETE FROM area_members WHERE account_id=${a.id}`);
          await tx.execute(sql`DELETE FROM team_members WHERE account_id=${a.id}`);
          for (const area of a.areas) await tx.execute(sql`INSERT INTO area_members VALUES (${area},${a.id})`);
          for (const team of a.teams) await tx.execute(sql`INSERT INTO team_members VALUES (${team},${a.id})`);
          if (hash || !a.enabled || previous?.outlet_id !== a.outletId || previous?.department_id !== a.departmentId || previous?.role !== a.role) {
            await tx.execute(sql`DELETE FROM sessions WHERE account_id=${a.id}`);
          }
        });
        break;
      }
      case 'outlet-identities': {
        const a = z.object({ id: idSchema, displayName: name, pin: z.string().regex(/^\d{6,12}$/).optional(),
          enabled: z.boolean().default(true) }).parse(request.body);
        const hash = a.pin ? await hashCredential(a.pin) : null;
        await db.transaction(async tx => {
          const previous = await one<{ pin_hash: string }>(tx, sql`SELECT pin_hash FROM outlet_identities WHERE public_id=${a.id} FOR UPDATE`);
          ensure(hash || previous, 400, 'PIN identitas baru wajib');
          await tx.execute(sql`INSERT INTO outlet_identities (public_id,display_name,pin_hash,enabled)
            VALUES (${a.id},${a.displayName},${hash ?? previous!.pin_hash},${a.enabled})
            ON CONFLICT(public_id) DO UPDATE SET display_name=excluded.display_name,pin_hash=excluded.pin_hash,enabled=excluded.enabled`);
          if (hash || !a.enabled) {
            if (hash) await tx.execute(sql`UPDATE outlet_identities SET pin_change_required=true WHERE public_id=${a.id}
              AND EXISTS (SELECT 1 FROM outlet_roles WHERE identity_id=${a.id} AND role='so')`);
            await tx.execute(sql`UPDATE sessions SET crew_id=NULL WHERE crew_id=${a.id}`);
            await tx.execute(sql`DELETE FROM so_verifications WHERE identity_id=${a.id}`);
          }
        });
        break;
      }
      case 'outlet-roles': {
        const r = z.object({ identityId: idSchema, outletId: idSchema, role: z.enum(['crew', 'so']),
          validFrom: z.iso.datetime({ offset: true }).nullable().default(null),
          validUntil: z.iso.datetime({ offset: true }).nullable().default(null) }).parse(request.body);
        await db.transaction(async tx => {
          await tx.execute(sql`UPDATE outlet_identities SET pin_change_required=true WHERE public_id=${r.identityId}
            AND ${r.role}='so' AND NOT EXISTS (SELECT 1 FROM outlet_roles WHERE identity_id=${r.identityId} AND role='so')`);
          await tx.execute(sql`INSERT INTO outlet_roles VALUES (${r.identityId},${r.outletId},${r.role},
            ${r.validFrom}::timestamptz,${r.validUntil}::timestamptz) ON CONFLICT(identity_id,outlet_id,role)
            DO UPDATE SET valid_from=excluded.valid_from,valid_until=excluded.valid_until`);
        });
        break;
      }
      case 'categories': {
        const c = master.extend({ kind: z.enum(ticketKinds), teamId: idSchema, priority: z.number().int().min(1).max(4),
          photoRequired: z.boolean().default(false), enabled: z.boolean().default(true),
          formFields: categoryFields.default([]), audience: z.enum(['all','outlet','office']).optional() }).parse(request.body);
        const previous = await one<{ kind: string; audience: string }>(db, sql`SELECT kind,audience FROM categories WHERE public_id=${c.id}`);
        ensure(!previous || previous.kind === c.kind, 409, 'Gunakan ID kategori baru untuk jenis tiket berbeda');
        const pos = !['incident','request'].includes(c.kind);
        const audience = c.audience ?? previous?.audience ?? (pos ? 'outlet' : 'all');
        ensure(!pos || audience === 'outlet', 400, 'Kategori POS hanya untuk outlet');
        await db.execute(sql`INSERT INTO categories (public_id,name,kind,team_id,default_priority,photo_required,enabled,form_fields,audience)
          VALUES (${c.id},${c.name},${c.kind},${c.teamId},${c.priority},
          ${c.photoRequired},${c.enabled},${JSON.stringify(c.formFields)}::jsonb,${audience}) ON CONFLICT(public_id) DO UPDATE SET
          name=excluded.name,team_id=excluded.team_id,default_priority=excluded.default_priority,
          photo_required=excluded.photo_required,enabled=excluded.enabled,form_fields=excluded.form_fields,audience=excluded.audience`);
        break;
      }
      case 'category-area-routes': {
        const r = z.object({ categoryId: idSchema, areaId: idSchema, teamId: idSchema }).parse(request.body);
        await db.execute(sql`INSERT INTO category_area_routes VALUES (${r.categoryId},${r.areaId},${r.teamId})
          ON CONFLICT(category_id,area_id) DO UPDATE SET team_id=excluded.team_id`);
        break;
      }
      case 'approval-routes': {
        const r = z.object({ areaId: idSchema, primaryId: idSchema, substituteId: idSchema.nullable().default(null),
          escalationId: idSchema.nullable().default(null), primaryUnavailable: z.boolean().default(false),
          substituteFrom: z.iso.datetime({ offset: true }).nullable().default(null),
          substituteUntil: z.iso.datetime({ offset: true }).nullable().default(null) }).parse(request.body);
        const available = await rows<{ account_id: string }>(db, sql`SELECT m.account_id FROM area_members m
          JOIN accounts a ON a.public_id=m.account_id WHERE m.area_id=${r.areaId} AND a.enabled AND a.role='sa'`);
        ensure(available.some(a => a.account_id === r.primaryId)
          && (!r.substituteId || (r.substituteId !== r.primaryId && available.some(a => a.account_id === r.substituteId))),
        400, 'SA utama dan pengganti harus berwenang di area');
        await db.transaction(async tx => {
          await tx.execute(sql`INSERT INTO approval_routes (area_id,primary_id,substitute_id,escalation_id,substitute_from,substitute_until,primary_unavailable)
          VALUES (${r.areaId},${r.primaryId},${r.substituteId},${r.escalationId},
          ${r.substituteFrom}::timestamptz,${r.substituteUntil}::timestamptz,${r.primaryUnavailable})
          ON CONFLICT(area_id) DO UPDATE SET primary_id=excluded.primary_id,substitute_id=excluded.substitute_id,
          escalation_id=excluded.escalation_id,substitute_from=excluded.substitute_from,substitute_until=excluded.substitute_until,
          primary_unavailable=excluded.primary_unavailable`);
          await tx.execute(sql`UPDATE approval_steps s SET due_at=now() FROM tickets t JOIN outlets o ON o.public_id=t.outlet_id
            WHERE t.public_id=s.ticket_id AND o.area_id=${r.areaId} AND s.status='pending' AND s.assigned_to IS NULL`);
        });
        break;
      }
      case 'approval-policy':
      case 'workflow-policy': {
        const policy = (resource === 'approval-policy' ? approvalPolicy : workflowPolicy).parse(request.body);
        await db.execute(sql`INSERT INTO settings (name,value) VALUES (${resource.replace('-', '_')},${JSON.stringify(policy)}::jsonb)
          ON CONFLICT(name) DO UPDATE SET value=excluded.value`);
        break;
      }
    }
    return { ok: true };
  });
}
