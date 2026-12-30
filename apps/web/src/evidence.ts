import { copy } from './i18n/index.js';

export async function compress(file: File) {
  const image = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 1600 / Math.max(image.width, image.height));
    if (ratio === 1 && file.size < 800000 && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(ratio * image.width));
    canvas.height = Math.max(1, Math.round(ratio * image.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(copy.fotoTidakBisaDikompres);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.9));
    if (!result) throw new Error(copy.fotoTidakBisaDikompres);
    return new File([result], 'bukti.jpg', { type: 'image/jpeg' });
  } finally {
    image.close();
  }
}
