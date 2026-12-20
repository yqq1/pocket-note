import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  device_label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS memos (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'normal' CHECK (status IN ('pinned', 'normal', 'abandoned')),
  pinned_at INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER,
  counted_completed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memos_active_sort
  ON memos(deleted_at, status, pinned_at, created_at);

CREATE TABLE IF NOT EXISTS memo_images (
  id TEXT PRIMARY KEY,
  memo_id TEXT REFERENCES memos(id) ON DELETE CASCADE,
  filename TEXT NOT NULL UNIQUE,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memo_images_memo_id
  ON memo_images(memo_id, sort_order);

CREATE TABLE IF NOT EXISTS checklists (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  completed_counted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS checklist_items (
  id TEXT PRIMARY KEY,
  checklist_id TEXT NOT NULL REFERENCES checklists(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  checked INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_checklist_items_parent
  ON checklist_items(checklist_id, sort_order, created_at);

CREATE TABLE IF NOT EXISTS app_stats (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  started_at INTEGER NOT NULL,
  memos_created INTEGER NOT NULL DEFAULT 0,
  memos_completed INTEGER NOT NULL DEFAULT 0,
  checklist_items_checked INTEGER NOT NULL DEFAULT 0,
  checklists_completed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  spent_date TEXT NOT NULL,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_active_date
  ON expenses(deleted_at, spent_date DESC, created_at DESC);
`;

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  return rows.some((r) => r.name === column);
}

function migrateAndInitStats(db: DatabaseSync): void {
  if (!hasColumn(db, 'memos', 'counted_completed')) {
    db.exec(
      'ALTER TABLE memos ADD COLUMN counted_completed INTEGER NOT NULL DEFAULT 0;',
    );
  }
  if (!hasColumn(db, 'memos', 'sort_order')) {
    db.exec(
      'ALTER TABLE memos ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;',
    );
    // Preserve legacy ordering per status group when backfilling existing databases
    db.exec('BEGIN');
    try {
      const legacyRows = db
        .prepare(
          `SELECT id, status
           FROM memos
           ORDER BY
             CASE status WHEN 'pinned' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END ASC,
             CASE status
               WHEN 'pinned' THEN COALESCE(pinned_at, created_at)
               WHEN 'normal' THEN created_at
               ELSE updated_at
             END DESC`,
        )
        .all() as Array<{ id: string; status: string }>;
      const counters: Record<string, number> = {};
      const updateOrder = db.prepare(
        'UPDATE memos SET sort_order = ? WHERE id = ?',
      );
      for (const row of legacyRows) {
        const nextIdx = counters[row.status] ?? 0;
        updateOrder.run(nextIdx, row.id);
        counters[row.status] = nextIdx + 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  if (!hasColumn(db, 'checklists', 'completed_counted')) {
    db.exec(
      'ALTER TABLE checklists ADD COLUMN completed_counted INTEGER NOT NULL DEFAULT 0;',
    );
  }

  const existingStats = db
    .prepare('SELECT id FROM app_stats WHERE id = 1')
    .get();
  if (existingStats) return;

  db.exec('BEGIN');
  try {
    const minMemo = (
      db.prepare('SELECT MIN(created_at) AS ts FROM memos').get() as {
        ts: number | null;
      }
    ).ts;
    const minChecklist = (
      db.prepare('SELECT MIN(created_at) AS ts FROM checklists').get() as {
        ts: number | null;
      }
    ).ts;
    const minSession = (
      db.prepare('SELECT MIN(created_at) AS ts FROM sessions').get() as {
        ts: number | null;
      }
    ).ts;

    const candidates = [minMemo, minChecklist, minSession].filter(
      (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0,
    );
    const startedAt =
      candidates.length > 0 ? Math.min(...candidates) : Date.now();

    const memosCreated = (
      db
        .prepare('SELECT COUNT(*) AS cnt FROM memos WHERE deleted_at IS NULL')
        .get() as { cnt: number }
    ).cnt;

    const checklistItemsChecked = (
      db
        .prepare('SELECT COUNT(*) AS cnt FROM checklist_items WHERE checked = 1')
        .get() as { cnt: number }
    ).cnt;

    const completedChecklists = db
      .prepare(
        `SELECT c.id
         FROM checklists c
         JOIN checklist_items i ON i.checklist_id = c.id
         GROUP BY c.id
         HAVING COUNT(*) > 0 AND SUM(CASE WHEN i.checked = 1 THEN 1 ELSE 0 END) = COUNT(*)`,
      )
      .all() as Array<{ id: string }>;

    const markCounted = db.prepare(
      'UPDATE checklists SET completed_counted = 1 WHERE id = ?',
    );
    for (const row of completedChecklists) {
      markCounted.run(row.id);
    }

    db.prepare(
      `INSERT INTO app_stats (
         id, started_at, memos_created, memos_completed, checklist_items_checked, checklists_completed
       ) VALUES (1, ?, ?, 0, ?, ?)`,
    ).run(
      startedAt,
      memosCreated,
      checklistItemsChecked,
      completedChecklists.length,
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function createDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);
  migrateAndInitStats(db);
  return db;
}
