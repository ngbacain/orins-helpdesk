import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { hashCredential } from '../apps/api/credentials.js';
import { assertCurrentSchema, connect, migrate, one } from './database.js';
import { seed } from './seed.js';

const command = process.argv[2];
if (command !== 'migrate' && command !== 'seed' && command !== 'bootstrap') throw new Error('Gunakan migrate, seed, atau bootstrap');
if (command === 'seed' && process.env.NODE_ENV === 'production') throw new Error('Seed CONTOH hanya untuk development dan test');
const db = await connect();
try {
  if (command === 'migrate') await migrate(db);
  else await assertCurrentSchema(db);
  if (command === 'seed') await seed(db, process.env.SEED_PASSWORD ?? '', process.env.SEED_CREW_PIN ?? '', process.env.SEED_SO_PIN ?? '');
  if (command === 'bootstrap') {
    const email = z.email().max(254).safeParse(process.env.BOOTSTRAP_ADMIN_EMAIL);
    const password = z.string().min(12).max(256).safeParse(process.env.BOOTSTRAP_ADMIN_PASSWORD);
    if (!email.success || !password.success) throw new Error('Atur email admin dan password bootstrap minimal 12 karakter');
    const hash = await hashCredential(password.data);
    await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(121551099)`);
      if (await one(tx, sql`SELECT public_id FROM accounts WHERE role='admin' LIMIT 1`)) {
        throw new Error('Akun admin sudah ada');
      }
      await tx.execute(sql`INSERT INTO accounts (public_id,email,display_name,password_hash,role)
        VALUES (${randomUUID()},${email.data.toLowerCase()},'Super Admin',${hash},'admin')`);
    });
    console.log('Akun admin awal dibuat');
  }
} finally {
  await db.close();
}
