export interface DeleteUndoCoordinator {
  runDelete(
    id: string,
    remoteDelete: () => Promise<void>,
    onDeleteFailedRollback: () => void,
  ): Promise<boolean>;
  runUndo<T>(
    id: string,
    remoteRestore: () => Promise<T>,
    onLocalRestore: () => void,
  ): Promise<{ mode: 'local' } | { mode: 'remote'; item: T }>;
}

/**
 * Coordinates optimistic delete vs rapid undo so that if an in-flight delete
 * fails after the user already clicked Undo, we restore locally instead of
 * calling remote restore (which would 404 and drop the item locally).
 */
export function createDeleteUndoCoordinator(): DeleteUndoCoordinator {
  const inFlight = new Map<string, Promise<boolean>>();
  const cancelled = new Set<string>();

  return {
    runDelete(id, remoteDelete, onDeleteFailedRollback) {
      cancelled.delete(id);
      const promise = (async () => {
        try {
          await remoteDelete();
          return true;
        } catch {
          if (!cancelled.has(id)) {
            onDeleteFailedRollback();
          }
          return false;
        } finally {
          inFlight.delete(id);
          cancelled.delete(id);
        }
      })();
      inFlight.set(id, promise);
      return promise;
    },

    async runUndo(id, remoteRestore, onLocalRestore) {
      cancelled.add(id);
      const pending = inFlight.get(id);
      if (pending) {
        const deletedOnServer = await pending;
        if (!deletedOnServer) {
          onLocalRestore();
          return { mode: 'local' as const };
        }
      }
      const item = await remoteRestore();
      return { mode: 'remote' as const, item };
    },
  };
}
