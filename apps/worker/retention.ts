import { sql } from 'drizzle-orm';
import { one, rows, type Database } from '../../db/database.js';
import { audit, getWorkflow } from '../api/ticket-data.js';
import type { EvidenceStorage } from '../api/storage.js';

export async function expireEvidence(db: Database, storage: EvidenceStorage, purgeFinal: boolean, now = new Date()) {
  const at = now.toISOString();
  const drafts = await rows<{ id: string }>(db, sql`SELECT public_id AS id FROM ticket_drafts WHERE expires_at<=${at}::timestamptz LIMIT 30`);
  let failures = 0;
  for (const draft of drafts) {
    try {
      await db.transaction(async tx => {
        const locked = await one(tx, sql`SELECT public_id FROM ticket_drafts WHERE public_id=${draft.id}::uuid AND expires_at<=${at}::timestamptz
          FOR UPDATE SKIP LOCKED`);
        if (!locked) return;
        const files = await rows<{ storage_key: string }>(tx, sql`SELECT storage_key FROM attachments WHERE draft_id=${draft.id}::uuid`);
        for (const file of files) await storage.remove(file.storage_key);
        await tx.execute(sql`DELETE FROM attachments WHERE draft_id=${draft.id}::uuid`);
        await tx.execute(sql`DELETE FROM ticket_drafts WHERE public_id=${draft.id}::uuid`);
      });
    } catch { failures++; }
  }
  if (!purgeFinal) return failures;
  const policy = await getWorkflow(db);
  const before = new Date(now.valueOf() - policy.evidenceRetentionDays * 86400000).toISOString();
  const expiring = sql`terminal_at<=${before}::timestamptz AND NOT evidence_hold`;
  const tickets = await rows<{ id: string }>(db, sql`SELECT public_id AS id FROM tickets t WHERE ${expiring}
    AND EXISTS (SELECT 1 FROM attachments a WHERE a.ticket_id=t.public_id AND a.purged_at IS NULL) ORDER BY terminal_at LIMIT 30`);
  for (const ticket of tickets) {
    try {
      await db.transaction(async tx => {
        const locked = await one(tx, sql`SELECT public_id FROM tickets WHERE public_id=${ticket.id}::uuid AND ${expiring} FOR UPDATE SKIP LOCKED`);
        if (!locked) return;
        const files = await rows<{ id: string; storage_key: string }>(tx, sql`SELECT public_id AS id,storage_key FROM attachments
          WHERE ticket_id=${ticket.id}::uuid AND purged_at IS NULL`);
        for (const file of files) {
          await storage.remove(file.storage_key);
          await tx.execute(sql`UPDATE attachments SET purged_at=${at}::timestamptz WHERE public_id=${file.id}::uuid`);
        }
        if (files.length) await audit(tx, ticket.id, 'worker', 'evidence_expired', { attachments: files.map(file => file.id) });
      });
    } catch { failures++; }
  }
  return failures;
}
