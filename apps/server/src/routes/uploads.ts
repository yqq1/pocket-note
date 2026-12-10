import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { ALLOWED_IMAGE_MIME_TYPES } from '@pocket-note/shared';
import type { AppVariables } from '../middleware/auth.js';
import { processAndSaveImage } from '../services/image.js';
import { signImageUrl, verifyImageSignature } from '../services/token.js';

interface UploadRouteDeps {
  db: DatabaseSync;
  uploadsDir: string;
  maxUploadBytes: number;
  tokenSecret: string;
  authMiddleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>;
}

const ALLOWED_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);

export function createUploadRoutes(
  deps: UploadRouteDeps,
): Hono<{ Variables: AppVariables }> {
  const router = new Hono<{ Variables: AppVariables }>();

  router.post('/', deps.authMiddleware, async (c) => {
    const formData = await c.req.formData().catch(() => null);
    if (!formData) {
      return c.json({ error: '无效的表单上传请求', code: 'BAD_REQUEST' }, 400);
    }

    const file = formData.get('file');
    if (!(file instanceof File)) {
      return c.json({ error: '缺少 file 图片字段', code: 'BAD_REQUEST' }, 400);
    }

    if (file.size === 0) {
      return c.json({ error: '图片文件为空', code: 'BAD_REQUEST' }, 400);
    }

    if (file.size > deps.maxUploadBytes) {
      return c.json(
        {
          error: `图片大小超出限制（最大 ${Math.round(deps.maxUploadBytes / (1024 * 1024))}MB）`,
          code: 'FILE_TOO_LARGE',
        },
        413,
      );
    }

    if (file.type && !ALLOWED_SET.has(file.type)) {
      return c.json(
        { error: '仅支持 JPG / PNG / WebP / GIF / AVIF 图片', code: 'UNSUPPORTED_MEDIA_TYPE' },
        415,
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    let saved;
    try {
      saved = await processAndSaveImage(buffer, deps.uploadsDir);
    } catch {
      return c.json({ error: '无法解析图片文件内容', code: 'INVALID_IMAGE' }, 400);
    }

    const id = crypto.randomUUID();
    const now = Date.now();

    deps.db
      .prepare(
        `INSERT INTO memo_images (id, memo_id, filename, width, height, size_bytes, sort_order, created_at)
         VALUES (?, NULL, ?, ?, ?, ?, 0, ?)`,
      )
      .run(id, saved.filename, saved.width, saved.height, saved.sizeBytes, now);

    return c.json(
      {
        id,
        filename: saved.filename,
        url: signImageUrl(saved.filename, deps.tokenSecret, now),
        width: saved.width,
        height: saved.height,
        sizeBytes: saved.sizeBytes,
      },
      201,
    );
  });

  router.get('/:filename', async (c) => {
    const rawFilename = c.req.param('filename');
    const safeName = path.basename(rawFilename);
    if (!safeName || safeName !== rawFilename) {
      return c.json({ error: '非法文件名', code: 'BAD_REQUEST' }, 400);
    }

    const exp = c.req.query('exp');
    const sig = c.req.query('sig');
    if (!verifyImageSignature(safeName, exp, sig, deps.tokenSecret)) {
      return c.json({ error: '图片签名无效或已过期', code: 'FORBIDDEN' }, 403);
    }

    const fullPath = path.join(deps.uploadsDir, safeName);
    let data: Buffer;
    try {
      data = await fs.readFile(fullPath);
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
        return c.json({ error: '图片不存在', code: 'NOT_FOUND' }, 404);
      }
      throw err;
    }

    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  return router;
}
