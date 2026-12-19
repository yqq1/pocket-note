export const GAME_IDS = ['mines', 'twentyFour', 'sudoku'] as const;
export type GameId = typeof GAME_IDS[number];

/** Small deterministic layouts: retrying a puzzle doesn't advance the level. */
function shuffled<T>(source: readonly T[], seed: number) {
  const result = [...source];
  let state = seed >>> 0;
  for (let i = result.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state / 4294967296) * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export type MineState = {
  level: number;
  size: number;
  total: number;
  mines: number[] | null;
  previousMines?: number[];
  open: number[];
  flags: number[];
  status: 'playing' | 'won' | 'lost';
};

const mineLevels = [
  [5, 3], [5, 4], [6, 6], [7, 8], [8, 10], [8, 13],
  [10, 20], [12, 30], [14, 42], [16, 56],
] as const;

export function newMineGame(level = 1): MineState {
  const [size, total] = mineLevels[Math.min(level, mineLevels.length) - 1]!;
  return { level, size, total, mines: null, open: [], flags: [], status: 'playing' };
}

export function restartMine(state: MineState): MineState {
  if (state.status === 'won') return newMineGame(state.level + 1);
  return { ...state, previousMines: state.mines ?? state.previousMines,
    mines: null, open: [], flags: [], status: 'playing' };
}

function neighbors(size: number, index: number) {
  const row = Math.floor(index / size);
  const column = index % size;
  const result: number[] = [];
  for (let r = Math.max(0, row - 1); r <= Math.min(size - 1, row + 1); r++) {
    for (let c = Math.max(0, column - 1); c <= Math.min(size - 1, column + 1); c++) {
      if (r !== row || c !== column) result.push(r * size + c);
    }
  }
  return result;
}

export function nearbyMines(state: MineState, cell: number) {
  return neighbors(state.size, cell).filter((i) => state.mines?.includes(i)).length;
}

function placeMines(state: MineState, cell: number) {
  const safe = [cell, ...neighbors(state.size, cell)];
  const previous = state.previousMines;
  const seed = state.level * 977 + cell + (previous ? Math.floor(Math.random() * 2 ** 32) : 0);
  const candidates = shuffled(range(state.size ** 2).filter((i) => !safe.includes(i)), seed);
  const mines = candidates.slice(0, state.total);
  // A different shuffle can still pick the same set, especially on small boards.
  if (previous && mines.every((i) => previous.includes(i))) {
    mines[0] = candidates[state.total]!;
  }
  return mines;
}

export function playMine(state: MineState, cell: number, flag = false): MineState {
  if (!Number.isInteger(cell) || cell < 0 || cell >= state.size ** 2 ||
      state.status !== 'playing' || state.open.includes(cell)) return state;
  if (flag) {
    if (state.flags.length >= state.total && !state.flags.includes(cell)) return state;
    return { ...state, flags: state.flags.includes(cell)
      ? state.flags.filter((i) => i !== cell) : [...state.flags, cell] };
  }
  if (state.flags.includes(cell)) return state;
  const mines = state.mines ?? placeMines(state, cell);
  const next = { ...state, mines, previousMines: undefined };
  if (mines.includes(cell)) return { ...next, status: 'lost' };

  const open = new Set(state.open);
  const queue = [cell];
  while (queue.length) {
    const i = queue.pop()!;
    if (open.has(i) || mines.includes(i) || state.flags.includes(i)) continue;
    open.add(i);
    if (nearbyMines(next, i) === 0) queue.push(...neighbors(state.size, i));
  }
  return { ...next, open: [...open],
    status: open.size === state.size ** 2 - state.total ? 'won' : 'playing' };
}

export type Operator = '+' | '−' | '×' | '÷';
export const OPERATORS: readonly Operator[] = ['+', '−', '×', '÷'];
export type NumberTile = { id: number; n: number; d: number; label: string };
export type TwentyFourState = { level: number; tiles: NumberTile[]; history: NumberTile[][] };

const PUZZLES = [[1, 2, 3, 4], [3, 3, 4, 4], [2, 3, 5, 7], [1, 3, 4, 6],
  [3, 3, 8, 8], [1, 5, 5, 5], [4, 4, 7, 7], [1, 4, 5, 6]];

export function newTwentyFour(level = 1): TwentyFourState {
  const numbers = PUZZLES[(level - 1) % PUZZLES.length]!;
  return { level, tiles: shuffled(numbers, level * 977).map((n, id) =>
    ({ id, n, d: 1, label: String(n) })), history: [] };
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : Math.abs(a);
}

export function combine(a: NumberTile, b: NumberTile, op: Operator, id: number): NumberTile | null {
  if (op === '÷' && b.n === 0) return null;
  let n = op === '+' ? a.n * b.d + b.n * a.d
    : op === '−' ? a.n * b.d - b.n * a.d : op === '×' ? a.n * b.n : a.n * b.d;
  let d = op === '÷' ? a.d * b.n : a.d * b.d;
  const divisor = gcd(n, d);
  n /= divisor;
  d /= divisor;
  if (d < 0) { n = -n; d = -d; }
  return { id, n, d, label: '(' + a.label + ' ' + op + ' ' + b.label + ')' };
}

export function playTwentyFour(state: TwentyFourState, first: number, second: number, op: Operator) {
  const a = state.tiles.find((tile) => tile.id === first);
  const b = state.tiles.find((tile) => tile.id === second);
  if (!a || !b || a === b || !OPERATORS.includes(op)) return null;
  const tile = combine(a, b, op, 4 + state.history.length);
  if (!tile) return null;
  return { ...state, tiles: [...state.tiles.filter((t) => t !== a && t !== b), tile],
    history: [...state.history, state.tiles] };
}

export function twentyFourWon(state: TwentyFourState) {
  return state.tiles.length === 1 && state.tiles[0]!.n === 24 * state.tiles[0]!.d;
}

export type SudokuState = {
  level: number; size: number; boxRows: number; boxCols: number;
  givens: number[]; board: number[];
};

function allowed(grid: readonly number[], size: number, boxRows: number, boxCols: number,
  idx: number, value: number) {
  const row = Math.floor(idx / size);
  const col = idx % size;
  for (let i = 0; i < size; i++) {
    if (grid[row * size + i] === value || grid[i * size + col] === value) return false;
  }
  const r0 = row - row % boxRows;
  const c0 = col - col % boxCols;
  for (let r = r0; r < r0 + boxRows; r++) {
    for (let c = c0; c < c0 + boxCols; c++) if (grid[r * size + c] === value) return false;
  }
  return true;
}

export function sudokuSolutionCount(givens: readonly number[], size: number, boxRows: number,
  boxCols: number) {
  const grid = [...givens];
  for (let i = 0; i < grid.length; i++) {
    const value = grid[i]!;
    if (!value) continue;
    grid[i] = 0;
    if (value < 1 || value > size || !allowed(grid, size, boxRows, boxCols, i, value)) return 0;
    grid[i] = value;
  }
  function visit(): number {
    let best = -1;
    let choices: number[] = [];
    for (let i = 0; i < grid.length; i++) {
      if (grid[i]) continue;
      const candidates = range(size).map((v) => v + 1)
        .filter((v) => allowed(grid, size, boxRows, boxCols, i, v));
      if (!candidates.length) return 0;
      if (best === -1 || candidates.length < choices.length) {
        best = i;
        choices = candidates;
        if (choices.length === 1) break;
      }
    }
    if (best === -1) return 1;
    let total = 0;
    for (const v of choices) {
      grid[best] = v;
      total += visit();
      if (total >= 2) break;
    }
    grid[best] = 0;
    return total;
  }
  return visit();
}

export function newSudoku(level = 1): SudokuState {
  const boxRows = level < 7 ? 2 : 3;
  const boxCols = level < 3 ? 2 : 3;
  const size = boxRows * boxCols;
  const blanks = Math.min(size === 4 ? 10 : size === 6 ? 23 : 46,
    size === 4 ? 6 + 2 * level : size === 6 ? 12 + 2 * (level - 2) : 32 + 2 * (level - 7));
  const seed = level * 971;
  const digits = shuffled(range(size).map((v) => v + 1), seed);
  const givens = range(size ** 2).map((i) => {
    const r = Math.floor(i / size);
    return digits[(r * boxCols + Math.floor(r / boxRows) + i % size) % size]!;
  });
  let removed = 0;
  for (const i of shuffled(range(size ** 2), seed + 237)) {
    const old = givens[i]!;
    givens[i] = 0;
    if (sudokuSolutionCount(givens, size, boxRows, boxCols) !== 1) givens[i] = old;
    else if (++removed >= blanks) break;
  }
  return { level, size, boxRows, boxCols, givens, board: [...givens] };
}

export function sudokuConflicts(state: SudokuState, idx: number) {
  const value = state.board[idx]!;
  if (!value) return false;
  const board = [...state.board];
  board[idx] = 0;
  return !allowed(board, state.size, state.boxRows, state.boxCols, idx, value);
}

export function sudokuWon(state: SudokuState) {
  return state.board.every((value, i) => value > 0 && !sudokuConflicts(state, i));
}

export function playSudoku(state: SudokuState, index: number, value: number): SudokuState {
  if (!Number.isInteger(index) || index < 0 || index >= state.board.length ||
      state.givens[index] || !Number.isInteger(value) || value < 0 || value > state.size ||
      sudokuWon(state)) return state;
  const board = [...state.board];
  board[index] = value;
  return { ...state, board };
}
