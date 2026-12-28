import { mkdir, readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

export interface Executor {
  execute(query: SQL): Promise<{ rows: Record<string, unknown>[] }>;
}

export interface Database extends Executor {
  transaction<T>(work: (tx: Executor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function rows<T>(db: Executor, query: SQL): Promise<T[]> {
  return (await db.execute(query)).rows as T[];
}

export async function one<T>(db: Executor, query: SQL): Promise<T | undefined> {
  return (await rows<T>(db, query))[0];
}

export async function connect(): Promise<Database> {
  if (process.env.EMBEDDED_PG_DIRECTORY) {
    if (process.env.NODE_ENV === 'production') throw new Error('Gunakan DATABASE_URL pada production');
    const [{ PGlite }, { drizzle: embedded }] = await Promise.all([
      import('@electric-sql/pglite'), import('drizzle-orm/pglite'),
    ]);
    await mkdir(process.env.EMBEDDED_PG_DIRECTORY, { recursive: true });
    const client = new PGlite(process.env.EMBEDDED_PG_DIRECTORY);
    const db = embedded(client);
    return {
      execute: query => db.execute(query),
      transaction: work => db.transaction(work),
      close: () => client.close(),
    };
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL belum diatur');
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000 });
  pool.on('error', error => {
    console.warn('Koneksi PostgreSQL idle terputus. Pool akan membuat koneksi baru.', (error as NodeJS.ErrnoException).code ?? 'PG_POOL_ERROR');
  });
  const db = drizzle(pool);
  return {
    execute: query => db.execute(query),
    transaction: work => db.transaction(work),
    close: () => pool.end(),
  };
}

export async function migrate(db: Database) {
  const directory = resolve('db/migrations/current');
  const migrations = (await readdir(directory)).filter(name => /^\d+_.+\.sql$/.test(name)).sort();
  if (migrations.length === 0) throw new Error('Tidak ada migrasi');
  await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(121551098)`);
    const installed = await one<{ exists: boolean }>(tx, sql`SELECT to_regclass('schema_migrations') IS NOT NULL AS exists`);
    if (installed?.exists) {
      await assertCurrentSchema(tx);
    } else {
      const occupied = await one(tx, sql`SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S') LIMIT 1`);
      if (occupied) throw new Error('Baseline bigint hanya dapat diinisialisasi pada database kosong');
      await tx.execute(sql`CREATE TABLE schema_migrations (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text UNIQUE NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    }
    const applied = new Set((await rows<{ name: string }>(tx, sql`SELECT name FROM schema_migrations`)).map(row => row.name));
    for (const name of migrations) {
      if (applied.has(name)) continue;
      const migration = await readFile(resolve(directory, name), 'utf8');
      // Drizzle's PostgreSQL drivers use different protocols for multi-statement SQL.
      // The migration file separates statements with a delimiter outside SQL bodies.
      for (const statement of migration.split(/^-- statement-breakpoint\s*$/m)) {
        if (statement.trim()) await tx.execute(sql.raw(statement));
      }
      await tx.execute(sql`INSERT INTO schema_migrations (name) VALUES (${name})`);
      console.log(`Migrasi ${name} diterapkan`);
    }
  });
}

export async function assertCurrentSchema(db: Executor) {
  const marker = await one<{ exists: boolean }>(db, sql`SELECT to_regclass('schema_migrations') IS NOT NULL AS exists`);
  const installed = marker?.exists && await one(db, sql`SELECT 1 FROM schema_migrations WHERE name='0001_identity_mvp.sql'`);
  if (!installed) throw new Error('Skema bigint belum tersedia. Gunakan database baru yang kosong; database lama tidak diubah.');
}
