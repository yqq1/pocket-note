import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import type { Checklist, Memo } from '@pocket-note/shared';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db/client.js';

const cleanupDirs: string[] = [];

async function setupApp() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pocket-note-reorder-'));
  cleanupDirs.push(tmpDir);

  const db = createDatabase(':memory:');
  const { app } = createApp({
    db,
    appPassword: 'test-password',
    tokenSecret: 'test-token-secret-at-least-16-chars',
    uploadsDir: path.join(tmpDir, 'uploads'),
    maxUploadBytes: 10 * 1024 * 1024,
  });

  const loginRes = await app.request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-password' }),
  });
  const { token } = (await loginRes.json()) as { token: string };
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  return { app, db, headers };
}

afterEach(async () => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('drag reorder persistence & memos.sort_order migration', () => {
  it('reorders memos within the same status group without affecting other groups and places new memos on top', async () => {
    const { app, db, headers } = await setupApp();

    const createMemo = async (content: string, status?: 'pinned' | 'normal' | 'abandoned') => {
      const res = await app.request('/api/memos', {
        method: 'POST',
        headers,
        body: JSON.stringify({ content, status }),
      });
      return ((await res.json()) as { item: Memo }).item;
    };

    const m1 = await createMemo('第一条');
    const m2 = await createMemo('第二条');
    const m3 = await createMemo('第三条');
    const p1 = await createMemo('置顶项', 'pinned');

    // Default order in normal: newest on top (m3, m2, m1)
    let listRes = await app.request('/api/memos', { headers });
    let { items } = (await listRes.json()) as { items: Memo[] };
    expect(items.map((m) => m.id)).toEqual([p1.id, m3.id, m2.id, m1.id]);

    // Reorder normal memos to [m1, m3, m2] (even if pinned id is passed, it is ignored for normal group)
    const reorderRes = await app.request('/api/memos/reorder', {
      method: 'POST',
      headers,
      body: JSON.stringify({ status: 'normal', ids: [m1.id, p1.id, m3.id, m2.id] }),
    });
    expect(reorderRes.status).toBe(200);

    listRes = await app.request('/api/memos', { headers });
    ({ items } = (await listRes.json()) as { items: Memo[] });
    expect(items.map((m) => m.id)).toEqual([p1.id, m1.id, m3.id, m2.id]);

    // Creating a new memo places it at top of normal group
    const m4 = await createMemo('最新一条');
    listRes = await app.request('/api/memos', { headers });
    ({ items } = (await listRes.json()) as { items: Memo[] });
    expect(items.map((m) => m.id)).toEqual([p1.id, m4.id, m1.id, m3.id, m2.id]);

    db.close();
  });

  it('reorders checklists and checklist items persistently', async () => {
    const { app, db, headers } = await setupApp();

    const makeList = async (title: string) => {
      const res = await app.request('/api/checklists', {
        method: 'POST',
        headers,
        body: JSON.stringify({ title }),
      });
      return ((await res.json()) as { item: Checklist }).item;
    };

    const c1 = await makeList('清单 A');
    const c2 = await makeList('清单 B');
    const c3 = await makeList('清单 C');

    const reorderListsRes = await app.request('/api/checklists/reorder', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ids: [c3.id, c1.id, c2.id] }),
    });
    expect(reorderListsRes.status).toBe(200);

    const listsRes = await app.request('/api/checklists', { headers });
    const { items: lists } = (await listsRes.json()) as { items: Checklist[] };
    expect(lists.map((c) => c.id)).toEqual([c3.id, c1.id, c2.id]);

    const addItem = async (title: string) => {
      const res = await app.request(`/api/checklists/${c1.id}/items`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title }),
      });
      return ((await res.json()) as { item: { id: string } }).item;
    };

    const i1 = await addItem('条目 1');
    const i2 = await addItem('条目 2');
    const i3 = await addItem('条目 3');

    const reorderItemsRes = await app.request(
      `/api/checklists/${c1.id}/items/reorder`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ ids: [i2.id, i3.id, i1.id] }),
      },
    );
    expect(reorderItemsRes.status).toBe(200);
    const { checklist } = (await reorderItemsRes.json()) as {
      checklist: Checklist;
    };
    expect(checklist.items.map((i) => i.id)).toEqual([i2.id, i3.id, i1.id]);

    db.close();
  });

  it('backfills memos.sort_order preserving legacy descending timestamp order on migration', async () => {
    const tmpDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'pocket-note-sort-migrate-'),
    );
    cleanupDirs.push(tmpDir);
    const dbPath = path.join(tmpDir, 'legacy-sort.db');

    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        device_label TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE memos (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'normal',
        pinned_at INTEGER,
        deleted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE memo_images (
        id TEXT PRIMARY KEY,
        memo_id TEXT REFERENCES memos(id) ON DELETE CASCADE,
        filename TEXT NOT NULL UNIQUE,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        size_bytes INTEGER NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE checklists (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE checklist_items (
        id TEXT PRIMARY KEY,
        checklist_id TEXT NOT NULL REFERENCES checklists(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        checked INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    legacy
      .prepare("INSERT INTO memos VALUES ('old', '旧', 'normal', NULL, NULL, 1000, 1000)")
      .run();
    legacy
      .prepare("INSERT INTO memos VALUES ('new', '新', 'normal', NULL, NULL, 2000, 2000)")
      .run();
    legacy.close();

    const db = createDatabase(dbPath);
    const rows = db
      .prepare(
        'SELECT id, sort_order FROM memos WHERE status = ? ORDER BY sort_order ASC',
      )
      .all('normal') as Array<{ id: string; sort_order: number }>;
    expect(rows).toEqual([
      { id: 'new', sort_order: 0 },
      { id: 'old', sort_order: 1 },
    ]);
    db.close();
  });
});
