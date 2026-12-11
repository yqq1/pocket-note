import type { DatabaseSync } from 'node:sqlite';
import type { AppStats } from '@pocket-note/shared';

interface AppStatsRow {
  started_at: number;
  memos_created: number;
  memos_completed: number;
  checklist_items_checked: number;
  checklists_completed: number;
}

export function getAppStats(db: DatabaseSync): AppStats {
  const row = db
    .prepare(
      `SELECT started_at, memos_created, memos_completed, checklist_items_checked, checklists_completed
       FROM app_stats WHERE id = 1`,
    )
    .get() as AppStatsRow | undefined;

  if (!row) {
    return {
      startedAt: Date.now(),
      memosCreated: 0,
      memosCompleted: 0,
      checklistItemsChecked: 0,
      checklistsCompleted: 0,
    };
  }

  return {
    startedAt: row.started_at,
    memosCreated: row.memos_created,
    memosCompleted: row.memos_completed,
    checklistItemsChecked: row.checklist_items_checked,
    checklistsCompleted: row.checklists_completed,
  };
}

export function recordMemoCreated(db: DatabaseSync): void {
  db.prepare(
    'UPDATE app_stats SET memos_created = memos_created + 1 WHERE id = 1',
  ).run();
}

export function recordMemoCompleted(db: DatabaseSync): void {
  db.prepare(
    'UPDATE app_stats SET memos_completed = memos_completed + 1 WHERE id = 1',
  ).run();
}

export function revertMemoCompleted(db: DatabaseSync): void {
  db.prepare(
    'UPDATE app_stats SET memos_completed = MAX(0, memos_completed - 1) WHERE id = 1',
  ).run();
}

export function adjustChecklistItemsChecked(
  db: DatabaseSync,
  delta: 1 | -1,
): void {
  db.prepare(
    'UPDATE app_stats SET checklist_items_checked = MAX(0, checklist_items_checked + ?) WHERE id = 1',
  ).run(delta);
}

/**
 * Synchronizes checklists_completed and checklists.completed_counted within an active transaction.
 * - Non-empty checklist reaching 100% checked for the first time in this round: +1 and mark counted.
 * - Unchecking back below 100% before reset (when allowRevert=true): -1 and unmark counted (prevents accidental double-counting).
 */
export function syncChecklistCompletion(
  db: DatabaseSync,
  checklistId: string,
  options: { allowRevert?: boolean } = {},
): void {
  const allowRevert = options.allowRevert ?? true;

  const checklistRow = db
    .prepare('SELECT completed_counted FROM checklists WHERE id = ?')
    .get(checklistId) as { completed_counted: number } | undefined;
  if (!checklistRow) return;

  const counts = db
    .prepare(
      `SELECT COUNT(*) AS total_count,
              COALESCE(SUM(CASE WHEN checked = 1 THEN 1 ELSE 0 END), 0) AS checked_count
       FROM checklist_items
       WHERE checklist_id = ?`,
    )
    .get(checklistId) as { total_count: number; checked_count: number };

  const isAllDone =
    counts.total_count > 0 && counts.checked_count === counts.total_count;

  if (isAllDone && checklistRow.completed_counted === 0) {
    db.prepare('UPDATE checklists SET completed_counted = 1 WHERE id = ?').run(
      checklistId,
    );
    db.prepare(
      'UPDATE app_stats SET checklists_completed = checklists_completed + 1 WHERE id = 1',
    ).run();
  } else if (!isAllDone && checklistRow.completed_counted === 1 && allowRevert) {
    db.prepare('UPDATE checklists SET completed_counted = 0 WHERE id = ?').run(
      checklistId,
    );
    db.prepare(
      'UPDATE app_stats SET checklists_completed = MAX(0, checklists_completed - 1) WHERE id = 1',
    ).run();
  }
}
