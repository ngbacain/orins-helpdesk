import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);

export function token() {
  return randomBytes(32).toString('base64url');
}

export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export async function hashCredential(value: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(value, salt, 64) as Buffer).toString('hex')}`;
}

export async function matchCredential(value: string, saved?: string) {
  const [salt = '', derived = ''] = saved?.split(':') ?? [];
  const actual = await derive(value, salt || 'missing-account', 64) as Buffer;
  const expected = Buffer.from(derived, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
