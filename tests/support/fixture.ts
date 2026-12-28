import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { drizzle as pgDrizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { migrate, type Database } from '../../db/database.js';
import { seed } from '../../db/seed.js';

function chunk(type: string, content: Buffer) {
  const data = Buffer.concat([Buffer.from(type), content]);
  const length = Buffer.alloc(4);
  const checksum = Buffer.alloc(4);
  length.writeUInt32BE(content.length);
  checksum.writeUInt32BE(crc32(data));
  return Buffer.concat([length, data, checksum]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(1, 0);
header.writeUInt32BE(1, 4);
header[8] = 8;
header[9] = 2;
export const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.from([0, 91, 51, 138]))), chunk('IEND', Buffer.alloc(0)),
]);

export function syntheticCredentials() {
  return {
    password: randomBytes(24).toString('base64url'),
    crewPin: String(randomInt(100000, 499999)),
    soPin: String(randomInt(500000, 999999)),
  };
}

export function emptyDatabase() {
  const client = new PGlite();
  const drizzleDb = drizzle(client);
  const db: Database = {
    execute: query => drizzleDb.execute(query),
    transaction: work => drizzleDb.transaction(work),
    close: () => client.close(),
  };
  return { db, client };
}

async function freshTestDatabase() {
  if (!process.env.DATABASE_URL) return { db: emptyDatabase().db, url: undefined };
  const name = 'orins_test_' + randomUUID().replaceAll('-', '');
  const url = new URL(process.env.DATABASE_URL);
  const control = new pg.Pool({ connectionString: url.href });
  control.on('error', error => console.warn('Koneksi kontrol PostgreSQL pengujian terputus', (error as NodeJS.ErrnoException).code));
  try { await control.query(`CREATE DATABASE "${name}"`); }
  catch (error) { await control.end(); throw error; }
  url.pathname = '/' + name;
  const pool = new pg.Pool({ connectionString: url.href });
  pool.on('error', error => console.warn('Koneksi PostgreSQL pengujian terputus', (error as NodeJS.ErrnoException).code));
  const orm = pgDrizzle(pool);
  const db: Database = {
    execute: query => orm.execute(query),
    transaction: work => orm.transaction(work),
    async close() {
      await pool.end();
      try { await control.query(`DROP DATABASE "${name}"`); }
      finally { await control.end(); }
    },
  };
  return { db, url: url.href };
}

export async function fixture(credentials = syntheticCredentials()) {
  const { db, url } = await freshTestDatabase();
  try {
    await migrate(db);
    await seed(db, credentials.password, credentials.crewPin, credentials.soPin);
    return { db, credentials, url };
  } catch (error) {
    await db.close();
    throw error;
  }
}
