import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db/client.js';

const cleanupDirs: string[] = [];

async function setupWithStaticDir(withOtaFiles: boolean) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pocket-note-ota-'));
  cleanupDirs.push(tmpDir);

  const staticDir = path.join(tmpDir, 'public');
  await fs.mkdir(staticDir, { recursive: true });
  await fs.writeFile(path.join(staticDir, 'index.html'), '<html>ok</html>');

  let zipBytes: Buffer | null = null;
  let expectedSha = '';

  if (withOtaFiles) {
    const otaDir = path.join(staticDir, 'ota');
    await fs.mkdir(otaDir, { recursive: true });
    zipBytes = Buffer.from('PK\x03\x04mock-zip-content-for-test');
    expectedSha = crypto.createHash('sha256').update(zipBytes).digest('hex');
    await fs.writeFile(path.join(otaDir, 'web-bundle.zip'), zipBytes);
    await fs.writeFile(
      path.join(otaDir, 'bundle-manifest.json'),
      JSON.stringify({
        version: '0.1.0-20261210163000',
        sha256: expectedSha,
        sizeBytes: zipBytes.byteLength,
        builtAt: 1796891400000,
        commit: 'abc1234',
      }),
    );
  }

  const db = createDatabase(':memory:');
  const { app } = createApp({
    db,
    appPassword: 'test-password',
    tokenSecret: 'test-token-secret-at-least-16-chars',
    uploadsDir: path.join(tmpDir, 'uploads'),
    maxUploadBytes: 10 * 1024 * 1024,
    staticDir,
  });

  const loginRes = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-password' }),
  });
  const { token } = (await loginRes.json()) as { token: string };

  return { app, db, token, zipBytes, expectedSha };
}

afterEach(async () => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('app-update OTA routes', () => {
  it('requires auth for /api/app-update/latest and returns unavailable when no ota bundle exists', async () => {
    const { app, db, token } = await setupWithStaticDir(false);

    const unauth = await app.request('/api/app-update/latest');
    expect(unauth.status).toBe(401);

    const res = await app.request('/api/app-update/latest', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { available: boolean; bundle: unknown };
    expect(body).toEqual({ available: false, bundle: null });

    db.close();
  });

  it('serves signed bundle download and blocks tampered signatures and direct /ota/* static access', async () => {
    const { app, db, token, zipBytes, expectedSha } =
      await setupWithStaticDir(true);

    // Direct static path to /ota/* must be blocked
    const directRes = await app.request('/ota/web-bundle.zip');
    expect(directRes.status).toBe(404);

    // Fetch latest metadata
    const latestRes = await app.request('/api/app-update/latest', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(latestRes.status).toBe(200);
    const latest = (await latestRes.json()) as {
      available: boolean;
      bundle: {
        version: string;
        sha256: string;
        sizeBytes: number;
        builtAt: number;
        commit: string | null;
        downloadUrl: string;
      };
    };
    expect(latest.available).toBe(true);
    expect(latest.bundle.version).toBe('0.1.0-20261210163000');
    expect(latest.bundle.sha256).toBe(expectedSha);
    expect(latest.bundle.commit).toBe('abc1234');
    expect(latest.bundle.downloadUrl).toContain('/api/app-update/bundle.zip?');

    // Valid signed download works without Authorization header (compatible with native Android downloader)
    const downloadRes = await app.request(latest.bundle.downloadUrl);
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers.get('content-type')).toBe('application/zip');
    const downloadedBytes = Buffer.from(await downloadRes.arrayBuffer());
    expect(downloadedBytes.equals(zipBytes!)).toBe(true);

    // Tampered signature rejected
    const tampered = await app.request(`${latest.bundle.downloadUrl}x`);
    expect(tampered.status).toBe(403);

    db.close();
  });
});
