import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeleteUndoCoordinator } from '../src/lib/undo-delete.ts';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('rapid undo during in-flight delete that FAILS restores locally without calling remote restore', async () => {
  const coord = createDeleteUndoCoordinator();
  const req = deferred();
  let rollbackCalled = 0;
  let localRestoreCalled = 0;
  let remoteRestoreCalled = 0;

  const delPromise = coord.runDelete(
    'exp-1',
    () => req.promise,
    () => {
      rollbackCalled += 1;
    },
  );

  const undoPromise = coord.runUndo(
    'exp-1',
    async () => {
      remoteRestoreCalled += 1;
      throw new Error('404 not deleted');
    },
    () => {
      localRestoreCalled += 1;
    },
  );

  req.reject(new Error('network error'));

  const deleted = await delPromise;
  const result = await undoPromise;

  assert.equal(deleted, false);
  assert.equal(result.mode, 'local');
  assert.equal(rollbackCalled, 0, 'delete catch must not double-rollback when undo took over');
  assert.equal(localRestoreCalled, 1, 'undo must restore locally when delete failed');
  assert.equal(remoteRestoreCalled, 0, 'undo must NOT call remote restore (would 404)');
});

test('rapid undo during in-flight delete that SUCCEEDS calls remote restore after delete finishes', async () => {
  const coord = createDeleteUndoCoordinator();
  const req = deferred();
  const order = [];

  const delPromise = coord.runDelete(
    'exp-2',
    async () => {
      await req.promise;
      order.push('deleted');
    },
    () => {
      order.push('rollback');
    },
  );

  const undoPromise = coord.runUndo(
    'exp-2',
    async () => {
      order.push('remote-restore');
      return { id: 'exp-2' };
    },
    () => {
      order.push('local-restore');
    },
  );

  req.resolve();

  const deleted = await delPromise;
  const result = await undoPromise;

  assert.equal(deleted, true);
  assert.deepEqual(result, { mode: 'remote', item: { id: 'exp-2' } });
  assert.deepEqual(order, ['deleted', 'remote-restore']);
});

test('failed delete without undo triggers local rollback exactly once', async () => {
  const coord = createDeleteUndoCoordinator();
  let rollbackCalled = 0;

  const deleted = await coord.runDelete(
    'exp-3',
    async () => {
      throw new Error('500 server error');
    },
    () => {
      rollbackCalled += 1;
    },
  );

  assert.equal(deleted, false);
  assert.equal(rollbackCalled, 1);
});

test('undo after delete already settled calls remote restore immediately', async () => {
  const coord = createDeleteUndoCoordinator();
  let remoteRestoreCalled = 0;

  await coord.runDelete('exp-4', async () => {}, () => {});
  const result = await coord.runUndo(
    'exp-4',
    async () => {
      remoteRestoreCalled += 1;
      return { id: 'exp-4' };
    },
    () => {
      throw new Error('should not local-restore');
    },
  );

  assert.equal(remoteRestoreCalled, 1);
  assert.deepEqual(result, { mode: 'remote', item: { id: 'exp-4' } });
});
