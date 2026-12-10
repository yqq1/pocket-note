import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db/client.js';

export interface TestContext {
  db: DatabaseSync;
  uploadsDir: string;
  app: ReturnType<typeof createApp>['app'];
  sse: ReturnType<typeof createApp>['sse'];
  login: (ip?: string) => Promise<string>;
  cleanup: () => Promise<void>;
}

export async function createTestContext(): Promise<TestContext> {
  const uploadsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pocket-note-test-'));
  const db = createDatabase(':memory:');
  const { app, sse } = createApp({
    db,
    appPassword: 'super-secret-password',
    tokenSecret: 'test-token-secret-at-least-32-chars!!',
    uploadsDir,
    maxUploadBytes: 5 * 1024 * 1024,
  });

  async function login(ip = '10.0.0.1'): Promise<string> {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': ip,
      },
      body: JSON.stringify({
        password: 'super-secret-password',
        deviceLabel: 'test-device',
      }),
    });
    if (res.status !== 200) {
      throw new Error(`Login failed with status ${res.status}`);
    }
    const data = (await res.json()) as { token: string };
    return data.token;
  }

  async function cleanup(): Promise<void> {
    db.close();
    await fs.rm(uploadsDir, { recursive: true, force: true });
  }

  return { db, uploadsDir, app, sse, login, cleanup };
}
