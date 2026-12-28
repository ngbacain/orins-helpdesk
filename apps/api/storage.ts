import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { ensure } from './errors.js';

export interface EvidenceStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

function objectKey(key: string) {
  ensure(/^[a-f\d-]{36}$/i.test(key), 500, 'Kunci penyimpanan tidak valid');
  return key;
}

export function diskStorage(directory: string): EvidenceStorage {
  const path = (key: string) => resolve(directory, objectKey(key));
  return {
    async put(key, body) {
      await mkdir(directory, { recursive: true });
      await writeFile(path(key), body, { flag: 'wx' });
    },
    get: key => readFile(path(key)),
    async remove(key) {
      try { await unlink(path(key)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    },
  };
}

export function createStorage(): EvidenceStorage {
  if (process.env.STORAGE_DRIVER === 's3') {
    const bucket = process.env.S3_BUCKET;
    if (!bucket || !process.env.S3_REGION) throw new Error('S3_BUCKET dan S3_REGION diperlukan');
    const client = new S3Client({
      region: process.env.S3_REGION,
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: Boolean(process.env.S3_ENDPOINT),
    });
    return {
      async put(key, body, contentType) {
        await client.send(new PutObjectCommand({ Bucket: bucket, Key: objectKey(key), Body: body, ContentType: contentType }));
      },
      async get(key) {
        const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey(key) }));
        if (!response.Body) throw new Error('Objek bukti kosong');
        return Buffer.from(await response.Body.transformToByteArray());
      },
      async remove(key) {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey(key) }));
      },
    };
  }
  if (process.env.NODE_ENV === 'production') throw new Error('Konfigurasi penyimpanan produksi diperlukan');
  if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== 'local') throw new Error('STORAGE_DRIVER tidak dikenal');
  return diskStorage(process.env.UPLOAD_DIRECTORY || 'uploads');
}

export function imageType(file: Buffer): string {
  if (file.length > 24 && file.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      && file.toString('ascii', 12, 16) === 'IHDR') return 'image/png';
  if (file.length > 16 && file[0] === 255 && file[1] === 216 && file[2] === 255
      && file.at(-2) === 255 && file.at(-1) === 217) return 'image/jpeg';
  if (file.length > 16 && file.toString('ascii', 0, 4) === 'RIFF'
      && file.toString('ascii', 8, 12) === 'WEBP' && file.readUInt32LE(4) + 8 === file.length) return 'image/webp';
  throw new Error('Bukti harus berupa PNG, JPEG, atau WebP yang valid');
}
