import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppStats } from '@pocket-note/shared';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db/client.js';

const cleanupDirs: string[] = [];

async function setupFreshApp() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pocket-note-stats-'));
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

  const fetchStats = async (): Promise<AppStats> => {
    const res = await app.request('/api/stats', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    return (await res.json()) as AppStats;
  };

  return { app, db, token, headers, fetchStats };
}

afterEach(async () => {
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('app stats tracking and migration', () => {
  it('requires auth for /api/stats and tracks memo lifecycle accurately', async () => {
    const { app, db, headers, fetchStats } = await setupFreshApp();

    const unauth = await app.request('/api/stats');
    expect(unauth.status).toBe(401);

    const initial = await fetchStats();
    expect(initial.memosCreated).toBe(0);
    expect(initial.memosCompleted).toBe(0);
    expect(initial.checklistItemsChecked).toBe(0);
    expect(initial.checklistsCompleted).toBe(0);
    expect(initial.startedAt).toBeGreaterThan(0);

    // 1. Create normal memo -> memosCreated +1
    const m1Res = await app.request('/api/memos', {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: '第一条想法' }),
    });
    const { item: m1 } = (await m1Res.json()) as { item: { id: string } };
    expect((await fetchStats()).memosCreated).toBe(1);

    // 2. Soft-delete normal memo (completed) -> memosCompleted +1
    await app.request(`/api/memos/${m1.id}`, { method: 'DELETE', headers });
    expect((await fetchStats()).memosCompleted).toBe(1);

    // 3. Undo delete (restore) within grace window -> memosCompleted -1
    await app.request(`/api/memos/${m1.id}/restore`, {
      method: 'POST',
      headers,
    });
    expect((await fetchStats()).memosCompleted).toBe(0);

    // 4. Delete again -> memosCompleted +1
    await app.request(`/api/memos/${m1.id}`, { method: 'DELETE', headers });
    expect((await fetchStats()).memosCompleted).toBe(1);

    // 5. Abandoned memo deleted -> must NOT increment memosCompleted, and restore must NOT decrement
    const m2Res = await app.request('/api/memos', {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: '放弃的念头', status: 'abandoned' }),
    });
    const { item: m2 } = (await m2Res.json()) as { item: { id: string } };
    await app.request(`/api/memos/${m2.id}`, { method: 'DELETE', headers });
    expect((await fetchStats()).memosCompleted).toBe(1);
    await app.request(`/api/memos/${m2.id}/restore`, {
      method: 'POST',
      headers,
    });
    expect((await fetchStats()).memosCompleted).toBe(1);

    // 6. Convert memo to checklist with deleteMemoAfter=true -> must NOT count as memo completed
    const m3Res = await app.request('/api/memos', {
      method: 'POST',
      headers,
      body: JSON.stringify({ content: '转入清单项' }),
    });
    const { item: m3 } = (await m3Res.json()) as { item: { id: string } };
    await app.request(`/api/memos/${m3.id}/to-checklist`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        newChecklistTitle: '测试清单',
        deleteMemoAfter: true,
      }),
    });
    const afterConvert = await fetchStats();
    expect(afterConvert.memosCreated).toBe(3);
    expect(afterConvert.memosCompleted).toBe(1);

    db.close();
  });

  it('tracks checklist item checks, 100% completion anti-spam revert, and reset new round', async () => {
    const { app, db, headers, fetchStats } = await setupFreshApp();

    const clRes = await app.request('/api/checklists', {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: '出差清单' }),
    });
    const { item: cl } = (await clRes.json()) as { item: { id: string } };

    const i1Res = await app.request(`/api/checklists/${cl.id}/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: '充电器' }),
    });
    const { item: i1 } = (await i1Res.json()) as { item: { id: string } };

    const i2Res = await app.request(`/api/checklists/${cl.id}/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: '身份证' }),
    });
    const { item: i2 } = (await i2Res.json()) as { item: { id: string } };

    // Check item 1 -> checked=1, completed=0
    await app.request(`/api/checklists/${cl.id}/items/${i1.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ checked: true }),
    });
    let s = await fetchStats();
    expect(s.checklistItemsChecked).toBe(1);
    expect(s.checklistsCompleted).toBe(0);

    // Check item 2 -> 100% reached -> checked=2, completed=1
    await app.request(`/api/checklists/${cl.id}/items/${i2.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ checked: true }),
    });
    s = await fetchStats();
    expect(s.checklistItemsChecked).toBe(2);
    expect(s.checklistsCompleted).toBe(1);

    // Accidental uncheck before reset -> checked=1, completed reverts to 0
    await app.request(`/api/checklists/${cl.id}/items/${i2.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ checked: false }),
    });
    s = await fetchStats();
    expect(s.checklistItemsChecked).toBe(1);
    expect(s.checklistsCompleted).toBe(0);

    // Re-check -> back to checked=2, completed=1
    await app.request(`/api/checklists/${cl.id}/items/${i2.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ checked: true }),
    });
    s = await fetchStats();
    expect(s.checklistItemsChecked).toBe(2);
    expect(s.checklistsCompleted).toBe(1);

    // Reset checklist -> locks achievement (no decrements) and starts new round
    await app.request(`/api/checklists/${cl.id}/reset`, {
      method: 'POST',
      headers,
    });
    s = await fetchStats();
    expect(s.checklistItemsChecked).toBe(2);
    expect(s.checklistsCompleted).toBe(1);

    // Complete second round -> checked=4, completed=2
    await app.request(`/api/checklists/${cl.id}/items/${i1.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ checked: true }),
    });
    await app.request(`/api/checklists/${cl.id}/items/${i2.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ checked: true }),
    });
    s = await fetchStats();
    expect(s.checklistItemsChecked).toBe(4);
    expect(s.checklistsCompleted).toBe(2);

    db.close();
  });

  it('smoothly migrates an existing pre-stats SQLite database and preserves locked started_at', async () => {
    const tmpDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'pocket-note-migrate-'),
    );
    cleanupDirs.push(tmpDir);
    const dbPath = path.join(tmpDir, 'legacy.db');

    // Create a legacy database without app_stats or new tracking columns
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

    const earliestTs = 1700000000000;
    legacy
      .prepare(
        "INSERT INTO sessions VALUES ('s1', 'hash1', 'PC', ?, ?)",
      )
      .run(earliestTs, earliestTs + 999999);
    legacy
      .prepare(
        "INSERT INTO memos VALUES ('m1', 'active1', 'normal', NULL, NULL, ?, ?)",
      )
      .run(earliestTs + 1000, earliestTs + 1000);
    legacy
      .prepare(
        "INSERT INTO memos VALUES ('m2', 'active2', 'pinned', ?, NULL, ?, ?)",
      )
      .run(earliestTs + 2000, earliestTs + 2000, earliestTs + 2000);
    legacy
      .prepare(
        "INSERT INTO memos VALUES ('m3', 'deleted', 'normal', NULL, ?, ?, ?)",
      )
      .run(earliestTs + 3000, earliestTs + 2500, earliestTs + 3000);
    legacy
      .prepare("INSERT INTO checklists VALUES ('c1', '已完成清单', 0, ?, ?)")
      .run(earliestTs + 4000, earliestTs + 4000);
    legacy
      .prepare("INSERT INTO checklists VALUES ('c2', '未完成清单', 1, ?, ?)")
      .run(earliestTs + 5000, earliestTs + 5000);
    legacy
      .prepare(
        "INSERT INTO checklist_items VALUES ('i1', 'c1', 'A', '', 1, 0, ?, ?)",
      )
      .run(earliestTs + 4100, earliestTs + 4100);
    legacy
      .prepare(
        "INSERT INTO checklist_items VALUES ('i2', 'c1', 'B', '', 1, 1, ?, ?)",
      )
      .run(earliestTs + 4200, earliestTs + 4200);
    legacy
      .prepare(
        "INSERT INTO checklist_items VALUES ('i3', 'c2', 'C', '', 1, 0, ?, ?)",
      )
      .run(earliestTs + 5100, earliestTs + 5100);
    legacy
      .prepare(
        "INSERT INTO checklist_items VALUES ('i4', 'c2', 'D', '', 0, 1, ?, ?)",
      )
      .run(earliestTs + 5200, earliestTs + 5200);
    legacy.close();

    // Reopen through createDatabase -> triggers migration + backfill
    const migrated = createDatabase(dbPath);
    const row = migrated
      .prepare('SELECT * FROM app_stats WHERE id = 1')
      .get() as {
      started_at: number;
      memos_created: number;
      memos_completed: number;
      checklist_items_checked: number;
      checklists_completed: number;
    };

    expect(row.started_at).toBe(earliestTs);
    expect(row.memos_created).toBe(2); // excludes soft-deleted m3
    expect(row.memos_completed).toBe(0);
    expect(row.checklist_items_checked).toBe(3); // i1, i2, i3
    expect(row.checklists_completed).toBe(1); // only c1 is 100%

    // Verify c1 was marked completed_counted=1 and c2=0
    const c1 = migrated
      .prepare('SELECT completed_counted FROM checklists WHERE id = ?')
      .get('c1') as { completed_counted: number };
    const c2 = migrated
      .prepare('SELECT completed_counted FROM checklists WHERE id = ?')
      .get('c2') as { completed_counted: number };
    expect(c1.completed_counted).toBe(1);
    expect(c2.completed_counted).toBe(0);
    migrated.close();

    // Reopen again -> must preserve locked stats without re-initializing
    const reopened = createDatabase(dbPath);
    const row2 = reopened
      .prepare('SELECT * FROM app_stats WHERE id = 1')
      .get() as { started_at: number; memos_created: number };
    expect(row2.started_at).toBe(earliestTs);
    expect(row2.memos_created).toBe(2);
    reopened.close();
  });
});
