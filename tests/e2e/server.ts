import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../apps/api/app.js';
import { diskStorage } from '../../apps/api/storage.js';
import { fixture } from '../support/fixture.js';

export async function startBrowserFixture() {
  const { db, credentials } = await fixture();
  const directory = await mkdtemp(join(tmpdir(), 'orins-browser-'));
  const app = await createApp(db, diskStorage(directory), { web: true });
  app.addHook('onClose', async () => {
    await db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const url = await app.listen({ host: '127.0.0.1', port: 0 });
  return { app, url, credentials };
}
