import { connect, migrate } from './database.js';
import { seed } from './seed.js';

const command = process.argv[2];
if (command !== 'migrate' && command !== 'seed') throw new Error('Gunakan migrate atau seed');
if (command === 'seed' && process.env.NODE_ENV === 'production') throw new Error('Seed CONTOH hanya untuk development dan test');
const db = await connect();
try {
  if (command === 'migrate') await migrate(db);
  else await seed(db, process.env.SEED_PASSWORD ?? '', process.env.SEED_CREW_PIN ?? '', process.env.SEED_SO_PIN ?? '');
} finally {
  await db.close();
}
