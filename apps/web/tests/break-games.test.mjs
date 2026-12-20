import test from 'node:test';
import assert from 'node:assert/strict';
import { solveMine } from '../src/lib/mine-solver.ts';
import {
  OPERATORS, combine, nearbyMines, newMineGame, restartMine, newSudoku, newTwentyFour,
  playMine, playSudoku, playTwentyFour, sudokuSolutionCount, sudokuWon, twentyFourWon,
} from '../src/lib/break-games.ts';

test('mines: every possible first tap and its neighbors are safe', () => {
  for (let level = 1; level <= 11; level++) {
    const game = newMineGame(level);
    for (let i = 0; i < game.size ** 2; i++) {
      const next = playMine(game, i);
      assert.equal(next.mines.length, game.total);
      assert(next.open.includes(i));
      assert.equal(nearbyMines(next, i), 0);
      assert.equal(solveMine(game.size, next.mines, i, level <= 3 ? 1 : level <= 6 ? 2 : 3).status, 'solved');
    }
  }
});

test('mines: flags, loss, win, and terminal actions', () => {
  const start = newMineGame();
  const flagged = playMine(start, 1, true);
  assert.deepEqual(flagged.flags, [1]);
  assert.equal(playMine(flagged, 1), flagged);
  let next = playMine({ ...playMine(flagged, 1, true), mines: [8,19,7] }, 0);
  const lost = playMine(next, next.mines[0]);
  assert.equal(lost.status, 'lost');
  assert.equal(playMine(lost, 2), lost);
  for (let i = 0; i < next.size ** 2; i++) {
    if (!next.mines.includes(i)) next = playMine(next, i);
  }
  assert.equal(next.status, 'won');
});

test('mines: progression and fresh layouts after the cap', () => {
  [[5,3],[5,4],[6,6],[7,8],[8,10],[8,13],[10,20],[12,30],[14,42],[16,56],[16,56]]
    .forEach((spec, i) => {
      const { size, total } = newMineGame(i + 1);
      assert.deepEqual([size, total], spec);
    });
  const game = playMine(newMineGame(10), 0);
  const next = restartMine({ ...game, status: 'won' });
  assert.notDeepEqual(new Set(game.mines), new Set(playMine(next, 0).mines));
});

test('mines: retry changes mine positions even with the same first tap and seed', (t) => {
  t.mock.method(Math, 'random', () => 0);
  for (const level of [1, 6, 10]) {
    const game = playMine(newMineGame(level), 0);
    const lost = playMine(game, game.mines[0]);
    assert.equal(lost.status, 'lost');
    const retry = JSON.parse(JSON.stringify(restartMine(lost)));
    const next = playMine(restartMine(retry), 0);
    assert.notDeepEqual(new Set(next.mines), new Set(game.mines));
    assert.equal(new Set(next.mines).size, game.total);
    assert(next.open.includes(0));
    assert.equal(nearbyMines(next, 0), 0);
    assert.deepEqual(playMine(next, next.mines[0]).mines, next.mines);
  }
});

test('mines: resume a legacy ninth board, retry, then win at the new cap', () => {
  const old = playMine(playMine({ ...newMineGame(6), level: 9,
    mines: [4,6,10,16,17,19,25,28,30,32,35,40,58] }, 63, true), 0);
  let game = JSON.parse(JSON.stringify(old));
  assert.deepEqual(restartMine(game), { ...newMineGame(6), level: 9, previousMines: old.mines });
  game = playMine(game, 63, true);
  for (const level of [9, 10]) {
    assert.equal(game.level, level);
    assert.equal(playMine(game, game.mines[0]).status, 'lost');
    for (let i = 0; i < game.size ** 2; i++) {
      if (!game.mines.includes(i)) game = playMine(game, i);
    }
    assert.equal(game.status, 'won');
    const next = restartMine(game);
    assert.deepEqual(next, level === 9 ? newMineGame(10) : { ...newMineGame(11), previousMines: game.mines });
    game = playMine(next, 0);
  }
});

test('old boards stay fixed, preflags are not evidence, legacy retries use actual dimensions', () => {
  const old = { ...newMineGame(2), mines:[10,4,15,11], flags:[4], open:[18] };
  const resumed = playMine(JSON.parse(JSON.stringify(old)),0);
  assert.deepEqual(resumed.mines,old.mines);
  assert.deepEqual(resumed.flags,old.flags);
  assert.equal(playMine(resumed,15).status,'lost');
  let game = { ...newMineGame(6), level:9 };
  for (let n=0;n<6;n++) {
    const flagged = playMine(game,1,true);
    assert.equal(flagged.mines,null);
    const next = playMine(flagged,0);
    assert.deepEqual(next.flags,[1]);
    assert(!next.open.includes(1) && !next.mines.includes(1));
    assert.equal(next.mines.length,13);
    assert.equal(solveMine(8,next.mines,0,3).status,'solved');
    assert.notDeepEqual(new Set(next.mines),new Set(game.previousMines));
    game = restartMine(next);
  }
});

function hasSolution(tiles) {
  if (tiles.length === 1) return tiles[0].n === 24 * tiles[0].d;
  for (const a of tiles) for (const b of tiles) {
    if (a === b) continue;
    for (const op of OPERATORS) {
      const c = combine(a, b, op, 0);
      if (c && hasSolution([...tiles.filter((x) => x !== a && x !== b), c])) return true;
    }
  }
  return false;
}

test('24: all curated puzzles have an exact solution', () => {
  for (let level = 1; level <= 8; level++) {
    const { tiles } = newTwentyFour(level);
    assert(hasSolution(tiles), 'No solution for level ' + level);
  }
});

test('24: cannot reuse a tile, division by zero is rejected, all four tiles are consumed', () => {
  let s = newTwentyFour();
  const id = (n) => s.tiles.find((x) => x.n === n).id;
  assert.equal(playTwentyFour(s, id(1), id(1), '×'), null);
  assert.equal(combine({ n: 1, d: 1 }, { n: 0, d: 1 }, '÷', 4), null);
  s = playTwentyFour(s, id(1), id(2), '×');
  s = playTwentyFour(s, 4, id(3), '×');
  s = playTwentyFour(s, 5, id(4), '×');
  assert.equal(s.history.length, 3);
  assert(twentyFourWon(s));
});

test('sudoku: predictable size progression and exactly one solution', () => {
  for (let level = 1; level <= 15; level++) {
    const s = newSudoku(level);
    assert.equal(s.size, level < 3 ? 4 : level < 7 ? 6 : 9);
    assert(s.givens.some((n) => n === 0));
    assert.equal(sudokuSolutionCount(s.givens, s.size, s.boxRows, s.boxCols), 1);
    const given = s.givens.findIndex(Boolean);
    assert.equal(playSudoku(s, given, 0), s);
    const blank = s.givens.indexOf(0);
    const changed = playSudoku(s, blank, 1);
    assert.equal(changed.board[blank], 1);
    assert.equal(s.board[blank], 0);
    assert.equal(sudokuWon(s), false);
  }
});

test('sudoku: illegal complete grid is not a win', () => {
  const s = { ...newSudoku(), board: Array(16).fill(1) };
  assert.equal(sudokuWon(s), false);
  const complete = { ...s, board: [1,2,3,4, 3,4,1,2, 2,1,4,3, 4,3,2,1] };
  assert.equal(sudokuWon(complete), true);
  assert.equal(playSudoku(complete, 0, 0), complete);
});
