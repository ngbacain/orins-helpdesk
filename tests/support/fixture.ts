import { randomBytes, randomInt } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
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

export async function fixture(credentials = syntheticCredentials()) {
  const { db, client } = emptyDatabase();
  await migrate(db);
  await seed(db, credentials.password, credentials.crewPin, credentials.soPin);
  return { db, credentials, client };
}
