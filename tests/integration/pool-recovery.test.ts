import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { fixture } from '../support/fixture.js';

it.skipIf(!process.env.DATABASE_URL)('A3 proses dengan pool idle tetap hidup dan menyambung lagi setelah PostgreSQL berhenti', async () => {
  const env = await fixture();
  const script = `
    import { sql } from 'drizzle-orm';
    import { connect, one } from './db/database.ts';
    import { createApp } from './apps/api/app.ts';
    import { diskStorage } from './apps/api/storage.ts';
    import { processDue } from './apps/worker/jobs.ts';
    const db = await connect();
    const app = await createApp(db, diskStorage('data/orins-pool-test-unused'));
    console.log(JSON.stringify(await one(db, sql\`SELECT pg_backend_pid() AS pid\`)));
    process.stdin.once('data', async () => {
      const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login',
        payload: { email: 'admin@contoh.invalid', password: process.env.ORINS_RECOVERY_PASSWORD } });
      await processDue(db);
      console.log(JSON.stringify({ apiStatus: response.statusCode, worker: 'ok' }));
      await app.close();
      await db.close();
      process.stdin.pause();
    });
  `;
  const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script],
    { env: { ...process.env, DATABASE_URL: env.url, EMBEDDED_PG_DIRECTORY: '', ORINS_RECOVERY_PASSWORD: env.credentials.password } });
  let output = '', errors = '';
  child.stdout.on('data', chunk => { output += String(chunk); });
  child.stderr.on('data', chunk => { errors += String(chunk); });
  const completed = once(child, 'exit');
  try {
    await expect.poll(() => output, { timeout: 6000 }).toMatch(/"pid":\d+/);
    const backend = Number(output.match(/"pid":(\d+)/)![1]);
    const pgCtl = process.env.ORINS_TEST_PG_CTL;
    const pgData = process.env.ORINS_TEST_PGDATA;
    if (pgCtl && pgData) {
      // PostgreSQL on Windows can inherit the launcher's pipe handles across a restart.
      const control = spawn(pgCtl, ['restart', '-D', pgData, '-m', 'fast', '-w', '-t', '15', '-l', pgData + '/restart.log'],
        { stdio: 'ignore', windowsHide: true });
      try {
        const [code] = await once(control, 'exit', { signal: AbortSignal.timeout(22000) });
        expect(code, 'pg_ctl restart harus berhasil').toBe(0);
      } finally {
        if (control.exitCode === null) control.kill();
      }
    } else {
      await env.db.execute(sql`SELECT pg_terminate_backend(${backend})`);
    }
    await delay(400);
    expect(child.exitCode, errors).toBeNull();
    child.stdin.write('check\n');
    const [exit] = await Promise.race([completed, delay(6000).then(() => { throw new Error('Proses API tidak selesai setelah cek pemulihan'); })]);
    expect(exit, errors).toBe(0);
    expect(output).toContain('"apiStatus":200,"worker":"ok"');
  } finally {
    child.kill();
    await completed;
    await env.db.close();
  }
}, 45000);
