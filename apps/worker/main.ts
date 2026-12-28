import nodemailer from 'nodemailer';
import { setTimeout as delay } from 'node:timers/promises';
import { assertCurrentSchema, connect } from '../../db/database.js';
import { createStorage } from '../api/storage.js';
import { deliverDue, processDue } from './jobs.js';
import { expireEvidence } from './retention.js';

const control = new AbortController();
process.once('SIGINT', () => control.abort());
process.once('SIGTERM', () => control.abort());
const host = process.env.SMTP_HOST;
const from = process.env.SMTP_FROM;
const smtp = host && from ? nodemailer.createTransport({
  host, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === 'true',
  requireTLS: process.env.SMTP_SECURE !== 'true',
  connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
}) : null;

if (!smtp) console.log('SMTP belum dikonfigurasi. Email tetap dalam antrean.');
const db = await connect();
const storage = createStorage();
try {
  await assertCurrentSchema(db);
  while (!control.signal.aborted) {
    try {
      await processDue(db);
      const failures = await expireEvidence(db, storage, process.env.PURGE_EXPIRED_EVIDENCE === 'true');
      if (failures) console.error(`Pembersihan bukti yang tertunda: ${failures}`);
      if (smtp && from) await deliverDue(db, async (email, message, id, ticket) => {
        const link = new URL('/tickets/' + ticket, process.env.PUBLIC_ORIGIN || 'http://127.0.0.1:3000');
        await smtp.sendMail({ from, to: email, subject: 'Notifikasi Orins Helpdesk', text: `${message}\n\nMasuk untuk melihat tiket\n${link.href}`,
          messageId: `<${id}@orins-helpdesk>` });
      });
    } catch {
      console.error('Worker gagal memproses satu siklus. Pemeriksaan akan diulang.');
    }
    await delay(10000, undefined, { signal: control.signal }).catch(error => {
      if (!control.signal.aborted) throw error;
    });
  }
} finally {
  smtp?.close();
  await db.close();
}
