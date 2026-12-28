import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { one, type Database } from '../../db/database.js';
import { idSchema, slots, uid } from '../../packages/contracts.js';
import { actorKey, currentActor } from './auth.js';
import { ensure, HttpError } from './errors.js';
import { audit, canCorrect, canSubmit, fileColumns, getTicket, type FileRow } from './ticket-data.js';
import { imageType, type EvidenceStorage } from './storage.js';

async function readImage(request: FastifyRequest) {
  const file = await request.file();
  ensure(file, 400, 'Pilih foto bukti');
  const body = await file.toBuffer();
  let type: string;
  try { type = imageType(body); }
  catch { throw new HttpError(400, 'Gunakan PNG, JPEG, atau WebP yang valid'); }
  const filename = [...file.filename].filter(char => char >= ' ' && char !== '\u007f' && char !== '/' && char !== '\\')
    .join('').slice(0, 160) || 'bukti';
  return { body, type, filename };
}

async function withStoredImage(request: FastifyRequest, storage: EvidenceStorage, key: string,
  image: Awaited<ReturnType<typeof readImage>>, save: (write: () => Promise<void>) => Promise<void>) {
  let stored = false;
  try {
    await save(async () => {
      await storage.put(key, image.body, image.type);
      stored = true;
    });
  } catch (error) {
    if (stored) {
      try { await storage.remove(key); }
      catch { request.log.error({ attachmentId: key }, 'Gagal membersihkan bukti tanpa referensi'); }
    }
    throw error;
  }
}

export function fileRoutes(app: FastifyInstance, db: Database, storage: EvidenceStorage) {
  app.post('/ticket-drafts', async (request, reply) => {
    const actor = await currentActor(db, request);
    const body = z.object({ ticketId: uid.optional(), outletId: idSchema.optional() }).parse(request.body);
    const ticket = body.ticketId ? await getTicket(db, actor, body.ticketId) : undefined;
    if (ticket) ensure(ticket.status === 'needs_correction' && canCorrect(actor, ticket), 403, 'Draft koreksi tidak diizinkan');
    const scope = await canSubmit(db, actor, ticket?.outlet_id ?? body.outletId);
    const id = randomUUID();
    await db.transaction(async tx => {
      await tx.execute(sql`SELECT 1 FROM accounts WHERE public_id=${actor.id} FOR UPDATE`);
      const present = await one<{ count: number }>(tx, sql`SELECT count(*)::int AS count FROM ticket_drafts
        WHERE actor_key=${actorKey(actor)} AND expires_at>now()`);
      ensure((present?.count ?? 0) < 5, 429, 'Batas lima draf aktif tercapai');
      await tx.execute(sql`INSERT INTO ticket_drafts (public_id,account_id,actor_key,outlet_id,ticket_id,ticket_version,expires_at)
        VALUES (${id}::uuid,${actor.id},${actorKey(actor)},${scope.outlet},${ticket?.id ?? null}::uuid,
          ${ticket?.version ?? null},now()+interval '24 hours')`);
    });
    reply.code(201);
    return { id };
  });

  app.post('/ticket-drafts/:id/attachments', async (request, reply) => {
    const actor = await currentActor(db, request);
    const { id } = z.object({ id: uid }).parse(request.params);
    const { slot } = z.object({ slot: z.enum(slots) }).parse(request.query);
    const image = await readImage(request);
    const key = randomUUID();
    await withStoredImage(request, storage, key, image, write => db.transaction(async tx => {
      const draft = await one(tx, sql`SELECT public_id FROM ticket_drafts WHERE public_id=${id}::uuid
        AND actor_key=${actorKey(actor)} AND expires_at>now() FOR UPDATE`);
      ensure(draft, 404, 'Draft tidak ditemukan');
      const count = await one<{ count: number }>(tx, sql`SELECT count(*)::int AS count FROM attachments WHERE draft_id=${id}::uuid`);
      ensure((count?.count ?? 0) < 8, 409, 'Batas delapan lampiran per draft');
      await write();
      await tx.execute(sql`INSERT INTO attachments (public_id,storage_key,file_type,bytes,filename,slot,draft_id)
        VALUES (${key}::uuid,${key},${image.type},${image.body.length},${image.filename},${slot},${id}::uuid)`);
    }));
    reply.code(201);
    return { id: key, filename: image.filename, slot };
  });

  app.post('/tickets/:id/attachments', async (request, reply) => {
    const actor = await currentActor(db, request);
    ensure(!['management', 'admin'].includes(actor.role), 403, 'Unggahan tidak diizinkan');
    const { id } = z.object({ id: uid }).parse(request.params);
    const image = await readImage(request);
    const key = randomUUID();
    await withStoredImage(request, storage, key, image, write => db.transaction(async tx => {
      const ticket = await getTicket(tx, actor, id, true);
      ensure(!['approval_pending', 'approval_rejected', 'needs_correction', 'rejected_it', 'cancelled', 'closed'].includes(ticket.status),
        409, 'Gunakan jalur pengajuan yang sesuai untuk menambahkan foto');
      const count = await one<{ count: number }>(tx, sql`SELECT count(*)::int AS count FROM attachments WHERE ticket_id=${id}::uuid`);
      ensure((count?.count ?? 0) < 20, 409, 'Batas lampiran tiket tercapai');
      await write();
      await tx.execute(sql`INSERT INTO attachments (public_id,storage_key,file_type,bytes,filename,slot,ticket_id)
        VALUES (${key}::uuid,${key},${image.type},${image.body.length},${image.filename},'photo',${id}::uuid)`);
      await audit(tx, id, actorKey(actor), 'photo_added', { attachmentId: key });
    }));
    reply.code(201);
    return { id: key, filename: image.filename, slot: 'photo' };
  });

  app.delete('/ticket-drafts/:id/attachments/:fileId', async request => {
    const actor = await currentActor(db, request);
    const { id, fileId } = z.object({ id: uid, fileId: uid }).parse(request.params);
    await db.transaction(async tx => {
      const draft = await one(tx, sql`SELECT public_id FROM ticket_drafts WHERE public_id=${id}::uuid
        AND actor_key=${actorKey(actor)} FOR UPDATE`);
      ensure(draft, 404, 'Draft tidak ditemukan');
      const deleted = await one<{ storage_key: string }>(tx, sql`DELETE FROM attachments
        WHERE public_id=${fileId}::uuid AND draft_id=${id}::uuid RETURNING storage_key`);
      ensure(deleted, 404, 'Bukti tidak ditemukan');
      await storage.remove(deleted.storage_key);
    });
    return { ok: true };
  });

  app.get('/attachments/:id/content', async (request, reply) => {
    const actor = await currentActor(db, request);
    const { id } = z.object({ id: uid }).parse(request.params);
    const file = await one<FileRow>(db, sql`SELECT ${fileColumns} FROM attachments WHERE public_id=${id}::uuid`);
    ensure(file, 404, 'Bukti tidak ditemukan');
    if (file.ticket_id) await getTicket(db, actor, file.ticket_id);
    else {
      const draft = await one(db, sql`SELECT public_id FROM ticket_drafts WHERE public_id=${file.draft_id}::uuid
        AND actor_key=${actorKey(actor)} AND expires_at>now()`);
      ensure(draft, 404, 'Bukti tidak ditemukan');
    }
    ensure(!file.purged_at, 410, 'Bukti telah dihapus sesuai retensi');
    reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff');
    return reply.type(file.file_type).send(await storage.get(file.storage_key));
  });
}
