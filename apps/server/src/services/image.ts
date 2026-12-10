import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const MAX_DIMENSION = 1920;
const WEBP_QUALITY = 82;

export interface SavedImageMeta {
  filename: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export async function processAndSaveImage(
  inputBuffer: Buffer,
  uploadsDir: string,
): Promise<SavedImageMeta> {
  await fs.mkdir(uploadsDir, { recursive: true });

  const pipeline = sharp(inputBuffer, { failOn: 'error' })
    .rotate()
    .resize({
      width: MAX_DIMENSION,
      height: MAX_DIMENSION,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: WEBP_QUALITY });

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

  const filename = `${crypto.randomUUID()}.webp`;
  const targetPath = path.join(uploadsDir, filename);
  await fs.writeFile(targetPath, data);

  return {
    filename,
    width: info.width,
    height: info.height,
    sizeBytes: data.byteLength,
  };
}

export async function deleteImageFileSafe(
  uploadsDir: string,
  filename: string,
): Promise<void> {
  const safeName = path.basename(filename);
  if (!safeName || safeName !== filename) return;
  try {
    await fs.unlink(path.join(uploadsDir, safeName));
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw err;
    }
  }
}
