import { connect } from '../../db/database.js';
import { createApp } from './app.js';
import { createStorage } from './storage.js';

const db = await connect();
const app = await createApp(db, createStorage(), { logger: true, web: true });
app.addHook('onClose', () => db.close());
process.once('SIGINT', () => { void app.close(); });
process.once('SIGTERM', () => { void app.close(); });
try {
  await app.listen({ host: process.env.HOST || '127.0.0.1', port: Number(process.env.PORT || 3000) });
} catch (error) {
  await app.close();
  throw error;
}
