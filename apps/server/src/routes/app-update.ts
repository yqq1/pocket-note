import fs from 'node:fs/promises';
import path from 'node:path';
import { Hono, type MiddlewareHandler } from 'hono';
import type { AppUpdateLatestResponse } from '@pocket-note/shared';
import type { AppVariables } from '../middleware/auth.js';
import {
  signAppBundleUrl,
  verifyAppBundleSignature,
} from '../services/token.js';

interface RawBundleManifest {
  version?: unknown;
  sha256?: unknown;
  sizeBytes?: unknown;
  builtAt?: unknown;
  commit?: unknown;
}

interface ParsedBundleManifest {
  version: string;
  sha256: string;
  sizeBytes: number;
  builtAt: number;
  commit: string | null;
}

export interface AppUpdateRoutesDeps {
  staticDir: string | null;
  tokenSecret: string;
  authMiddleware: MiddlewareHandler<{ Variables: AppVariables }>;
}

const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

async function readOtaManifest(
  staticDir: string | null,
): Promise<{ manifest: ParsedBundleManifest; zipPath: string } | null> {
  if (!staticDir) return null;

  const otaDir = path.resolve(staticDir, 'ota');
  const manifestPath = path.join(otaDir, 'bundle-manifest.json');
  const zipPath = path.join(otaDir, 'web-bundle.zip');

  try {
    const [rawText, zipStat] = await Promise.all([
      fs.readFile(manifestPath, 'utf8'),
      fs.stat(zipPath),
    ]);
    if (!zipStat.isFile() || zipStat.size <= 0) return null;

    const parsed = JSON.parse(rawText) as RawBundleManifest;
    if (
      typeof parsed.version !== 'string' ||
      parsed.version.trim().length === 0 ||
      typeof parsed.sha256 !== 'string' ||
      !SHA256_HEX_RE.test(parsed.sha256.toLowerCase()) ||
      typeof parsed.builtAt !== 'number' ||
      !Number.isFinite(parsed.builtAt) ||
      parsed.builtAt <= 0
    ) {
      return null;
    }

    const sizeBytes =
      typeof parsed.sizeBytes === 'number' &&
      Number.isFinite(parsed.sizeBytes) &&
      parsed.sizeBytes > 0
        ? parsed.sizeBytes
        : zipStat.size;

    const commit =
      typeof parsed.commit === 'string' && parsed.commit.trim().length > 0
        ? parsed.commit.trim()
        : null;

    return {
      manifest: {
        version: parsed.version.trim(),
        sha256: parsed.sha256.toLowerCase(),
        sizeBytes,
        builtAt: parsed.builtAt,
        commit,
      },
      zipPath,
    };
  } catch {
    return null;
  }
}

export function createAppUpdateRoutes(deps: AppUpdateRoutesDeps) {
  const router = new Hono<{ Variables: AppVariables }>();

  router.get('/latest', deps.authMiddleware, async (c) => {
    const resolved = await readOtaManifest(deps.staticDir);
    if (!resolved) {
      const empty: AppUpdateLatestResponse = { available: false, bundle: null };
      return c.json(empty);
    }

    const { manifest } = resolved;
    const downloadUrl = signAppBundleUrl(manifest.version, deps.tokenSecret);

    const payload: AppUpdateLatestResponse = {
      available: true,
      bundle: {
        ...manifest,
        downloadUrl,
      },
    };
    return c.json(payload, 200, { 'Cache-Control': 'no-store' });
  });

  router.get('/bundle.zip', async (c) => {
    const version = c.req.query('v');
    const exp = c.req.query('exp');
    const sig = c.req.query('sig');

    if (!verifyAppBundleSignature(version, exp, sig, deps.tokenSecret)) {
      return c.json({ error: '更新包链接无效或已过期', code: 'FORBIDDEN' }, 403);
    }

    const resolved = await readOtaManifest(deps.staticDir);
    if (!resolved || resolved.manifest.version !== version) {
      return c.json({ error: '更新包已更新或不存在，请重新检查', code: 'NOT_FOUND' }, 404);
    }

    try {
      const bytes = await fs.readFile(resolved.zipPath);
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Length': String(bytes.byteLength),
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return c.json({ error: '更新包读取失败', code: 'NOT_FOUND' }, 404);
    }
  });

  return router;
}
