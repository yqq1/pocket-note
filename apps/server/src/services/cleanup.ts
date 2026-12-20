import type { DatabaseSync } from 'node:sqlite';
import { SOFT_DELETE_GRACE_MS } from '@pocket-note/shared';
import { deleteImageFileSafe } from './image.js';

const ORPHAN_UPLOAD_GRACE_MS = 30 * 60 * 1000; // 30 minutes

export interface CleanupSummary {
  expiredSessions: number;
  purgedMemos: number;
  purgedExpenses: number;
  purgedOrphanImages: number;
}

export async function runCleanup(
  db: DatabaseSync,
  uploadsDir: string,
  now = Date.now(),
): Promise<CleanupSummary> {
  // 1. Expired sessions
  const sessionRes = db
    .prepare('DELETE FROM sessions WHERE expires_at < ?')
    .run(now);

  // 2. Soft-deleted memos past grace window
  const memoCutoff = now - SOFT_DELETE_GRACE_MS;
  const expiredMemoRows = db
    .prepare(
      'SELECT id FROM memos WHERE deleted_at IS NOT NULL AND deleted_at < ?',
    )
    .all(memoCutoff) as Array<{ id: string }>;

  const filesToDelete: string[] = [];

  if (expiredMemoRows.length > 0) {
    const memoImagesStmt = db.prepare(
      'SELECT filename FROM memo_images WHERE memo_id = ?',
    );
    const deleteMemoStmt = db.prepare('DELETE FROM memos WHERE id = ?');

    for (const row of expiredMemoRows) {
      const imgs = memoImagesStmt.all(row.id) as Array<{ filename: string }>;
      for (const img of imgs) {
        filesToDelete.push(img.filename);
      }
      deleteMemoStmt.run(row.id);
    }
  }

  // 3. Soft-deleted expenses past grace window
  const expenseRes = db
    .prepare('DELETE FROM expenses WHERE deleted_at IS NOT NULL AND deleted_at < ?')
    .run(memoCutoff);

  // 4. Unattached orphan uploads older than 30 minutes
  const orphanCutoff = now - ORPHAN_UPLOAD_GRACE_MS;
  const orphanRows = db
    .prepare(
      'SELECT id, filename FROM memo_images WHERE memo_id IS NULL AND created_at < ?',
    )
    .all(orphanCutoff) as Array<{ id: string; filename: string }>;

  if (orphanRows.length > 0) {
    const deleteOrphanStmt = db.prepare('DELETE FROM memo_images WHERE id = ?');
    for (const row of orphanRows) {
      filesToDelete.push(row.filename);
      deleteOrphanStmt.run(row.id);
    }
  }

  for (const filename of filesToDelete) {
    await deleteImageFileSafe(uploadsDir, filename);
  }

  return {
    expiredSessions: Number(sessionRes.changes),
    purgedMemos: expiredMemoRows.length,
    purgedExpenses: Number(expenseRes.changes),
    purgedOrphanImages: orphanRows.length,
  };
}

export function startCleanupTimer(
  db: DatabaseSync,
  uploadsDir: string,
  intervalMs = 5 * 60 * 1000,
): NodeJS.Timeout {
  const timer = setInterval(() => {
    void runCleanup(db, uploadsDir).catch((err) => {
      console.error('[cleanup] failed:', err);
    });
  }, intervalMs);
  timer.unref();
  return timer;
}
