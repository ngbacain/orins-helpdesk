import { execFile } from 'node:child_process';
import console from 'node:console';
import { access, cp, lstat, mkdtemp, rename, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { promisify } from 'node:util';

const source = process.env.UPLOAD_DIRECTORY;
const target = process.env.OFFSITE_BACKUP_DIRECTORY;
const connection = process.env.DATABASE_URL;
if (process.env.STORAGE_DRIVER !== 'local' || !source || !target || !connection || !isAbsolute(source) || !isAbsolute(target)) {
  throw new Error('Atur STORAGE_DRIVER=local, DATABASE_URL, UPLOAD_DIRECTORY dan OFFSITE_BACKUP_DIRECTORY absolut');
}
const within = (parent, child) => {
  const path = relative(resolve(parent), resolve(child));
  return path === '' || (!path.startsWith('..' + sep) && path !== '..' && !isAbsolute(path));
};
if (within(source, target) || within(target, source)) throw new Error('Pisahkan lokasi bukti dan backup');

await access(join(target, '.orins-offsite'), constants.R_OK);
if (!(await stat(source)).isDirectory() || !(await stat(target)).isDirectory()) throw new Error('Folder bukti atau backup tidak tersedia');
const database = new URL(connection);
if (!['postgres:', 'postgresql:'].includes(database.protocol)) throw new Error('DATABASE_URL harus memakai PostgreSQL');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const staging = await mkdtemp(join(target, '.orins-incomplete-'));
await promisify(execFile)(process.env.PG_DUMP_BIN || 'pg_dump', [
  '--no-password', '--format=custom', '--file', join(staging, 'database.dump'), '--dbname', decodeURIComponent(database.pathname.slice(1)),
], {
  env: { ...process.env, PGHOST: database.hostname, PGPORT: database.port || '5432',
    PGUSER: decodeURIComponent(database.username), PGPASSWORD: decodeURIComponent(database.password),
    PGSSLMODE: database.searchParams.get('sslmode') || process.env.PGSSLMODE || 'prefer' },
});
await cp(source, join(staging, 'uploads'), { recursive: true, errorOnExist: true, force: false, filter: async path => {
  if ((await lstat(path)).isSymbolicLink()) throw new Error('Symlink pada folder bukti perlu ditinjau sebelum backup');
  return true;
} });
await writeFile(join(staging, 'manifest.txt'), 'Orins Helpdesk\nBackup UTC ' + stamp + '\n');
await rename(staging, join(target, 'orins-' + stamp));
console.log('Backup Orins selesai, ' + stamp);
