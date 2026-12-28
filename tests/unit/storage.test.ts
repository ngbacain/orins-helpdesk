import { afterEach, expect, it, vi } from 'vitest';
import { createStorage } from '../../apps/api/storage.js';

afterEach(() => vi.unstubAllEnvs());

it('disk produksi wajib dikonfigurasi eksplisit beserta tujuan backup eksternal', () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('STORAGE_DRIVER', 'local');
  vi.stubEnv('UPLOAD_DIRECTORY', '/orins/uploads');
  vi.stubEnv('OFFSITE_BACKUP_DIRECTORY', '');
  expect(() => createStorage()).toThrow();
  vi.stubEnv('OFFSITE_BACKUP_DIRECTORY', '/orins/offsite');
  expect(() => createStorage()).not.toThrow();
});
