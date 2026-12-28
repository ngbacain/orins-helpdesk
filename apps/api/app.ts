import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import staticFiles from '@fastify/static';
import swagger from '@fastify/swagger';
import { ZodError } from 'zod';
import { assertCurrentSchema, type Database } from '../../db/database.js';
import { authRoutes } from './auth.js';
import { configurationRoutes } from './configuration.js';
import { approvalRoutes } from './approvals.js';
import { fileRoutes } from './files.js';
import { ticketRoutes } from './tickets.js';
import { ensure, HttpError } from './errors.js';
import type { EvidenceStorage } from './storage.js';

export async function createApp(db: Database, storage: EvidenceStorage, options: { logger?: boolean; web?: boolean } = {}) {
  await assertCurrentSchema(db);
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 256 * 1024 });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: Number(process.env.MAX_EVIDENCE_BYTES || 5 * 1024 * 1024),
    files: 1, fields: 0, parts: 1 } });
  await app.register(rateLimit, { max: 180, timeWindow: '1 minute' });
  await app.register(swagger, { openapi: { info: { title: 'Orins Helpdesk', version: '1.0.0' },
    components: { securitySchemes: { sessionCookie: { type: 'apiKey', in: 'cookie', name: 'orins_session' } } } } });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({ message: 'Isian tidak valid', fields: error.issues.map(issue => ({
        field: issue.path.join('.'), message: issue.message,
      })) });
    }
    if (error instanceof HttpError) return reply.code(error.statusCode).send({ message: error.message });
    const info = error as { statusCode?: number; code?: string; cause?: { code?: string } };
    if (['23503', '23505', '23514'].includes(info.cause?.code ?? info.code ?? '')) {
      return reply.code(409).send({ message: 'Data bertentangan dengan konfigurasi atau referensi tersimpan' });
    }
    if (info.statusCode && info.statusCode < 500) {
      return reply.code(info.statusCode).send({ message: info.statusCode === 413 ? 'Ukuran bukti melebihi batas' : 'Permintaan tidak dapat diproses' });
    }
    request.log.error({ code: info.cause?.code ?? info.code }, 'Kesalahan API');
    return reply.code(500).send({ message: 'Server gagal memproses permintaan' });
  });
  await app.register(async api => {
    api.addHook('onRequest', async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      reply.header('X-Content-Type-Options', 'nosniff');
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        const origin = req.headers.origin;
        const expected = process.env.PUBLIC_ORIGIN || `${req.protocol}://${req.host}`;
        ensure(req.headers['sec-fetch-site'] !== 'cross-site' && (!origin || origin === expected), 403, 'Asal permintaan tidak diizinkan');
      }
    });
    api.get('/health', async () => ({ ok: true }));
    api.get('/openapi.json', async () => app.swagger());
    authRoutes(api, db);
    configurationRoutes(api, db);
    ticketRoutes(api, db);
    approvalRoutes(api, db);
    fileRoutes(api, db, storage);
  }, { prefix: '/api/v1' });
  const web = resolve('dist/web');
  if (options.web && existsSync(resolve(web, 'index.html'))) {
    await app.register(staticFiles, { root: web });
  }
  return app;
}
