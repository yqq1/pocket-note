export type Tier = 1 | 2 | 3;
export type Constraint = { cells: number[]; count: number };
type Budget = { left: number; deadline: number };
type Facts = Map<number, boolean>; // true = mine, false = safe

const exhausted = Symbol('budget');
const conflict = Symbol('contradiction');

function spend(budget: Budget) {
  if (--budget.left < 0 || (budget.deadline !== Infinity && performance.now() >= budget.deadline)) {
    throw exhausted;
  }
}

const adjacency = new Map<number, number[][]>();
export function neighbors(size: number, index: number) {
  let table = adjacency.get(size);
  if (!table) {
    table = Array.from({ length: size * size }, (_, i) => {
      const row = Math.floor(i / size);
      const col = i % size;
      const cells: number[] = [];
      for (let r = Math.max(0, row - 1); r <= Math.min(size - 1, row + 1); r++) {
        for (let c = Math.max(0, col - 1); c <= Math.min(size - 1, col + 1); c++) {
          if (r !== row || c !== col) cells.push(r * size + c);
        }
      }
      return cells;
    });
    adjacency.set(size, table);
  }
  return table[index]!;
}

// Only public equations enter this layer. No reveal function is available to hypotheses.
function propagate(local: Constraint[], global: Constraint, facts: Facts, combine: boolean, budget: Budget) {
  let used: Tier = 1;
  for (;;) {
    spend(budget);
    const before = facts.size;
    const rows: Constraint[] = [];
    const seen = new Map<string, number>();
    function add(cells: number[], count: number, store = true) {
      if (count < 0 || count > cells.length) throw conflict;
      if (!cells.length) return;
      if (count === 0 || count === cells.length) {
        for (const cell of cells) {
          if (facts.has(cell) && facts.get(cell) !== (count > 0)) throw conflict;
          facts.set(cell, count > 0);
        }
        return;
      }
      const key = cells.join(',');
      if (seen.has(key)) {
        if (seen.get(key) !== count) throw conflict;
        return;
      }
      seen.set(key, count);
      if (store) rows.push({ cells, count });
    }
    function reduce(row: Constraint, store: boolean) {
      let count = row.count;
      const cells: number[] = [];
      for (const i of row.cells) {
        if (!facts.has(i)) cells.push(i);
        else if (facts.get(i)) count--;
      }
      add(cells, count, store);
    }
    for (const row of local) reduce(row, true);
    reduce(global, false);
    if (facts.size !== before) continue;
    if (!combine) return used;

    // Appending differences makes them available for subsequent subset comparisons.
    for (let i = 1; i < rows.length && facts.size === before; i++) {
      spend(budget);
      const a = rows[i]!;
      for (let j = 0; j < i; j++) {
        const b = rows[j]!;
        if (a.cells.length === b.cells.length) continue;
        const small = a.cells.length < b.cells.length ? a : b;
        const large = small === a ? b : a;
        if (!small.cells.every(c => large.cells.includes(c))) continue;
        add(large.cells.filter(c => !small.cells.includes(c)), large.count - small.count);
        if (rows.length > 512) throw exhausted;
      }
    }
    if (facts.size === before) return used;
    used = 2;
  }
}

function deduce(local: Constraint[], global: Constraint, tier: Tier, budget: Budget) {
  const facts: Facts = new Map();
  const used = propagate(local, global, facts, tier >= 2, budget);
  if (facts.size || tier < 3) return { facts, used };
  function impossible(cell: number, mine: boolean) {
    try {
      propagate(local, global, new Map([[cell, mine]]), true, budget);
      return false;
    } catch (error) {
      if (error === conflict) return true;
      throw error;
    }
  }
  const frontier = new Set(local.flatMap(row => row.cells));
  for (const cell of frontier) {
    const safeImpossible = impossible(cell, false);
    const mineImpossible = impossible(cell, true);
    if (safeImpossible && mineImpossible) throw conflict;
    if (safeImpossible || mineImpossible) {
      facts.set(cell, safeImpossible);
      return { facts, used: 3 as const };
    }
  }
  return { facts, used };
}

function failure(error: unknown) {
  if (error === exhausted) return 'budget' as const;
  if (error === conflict) return 'contradiction' as const;
  throw error;
}

export function infer(local: Constraint[], global: Constraint, tier: Tier, limit = 20000) {
  const normalize = (row: Constraint) => ({ ...row, cells: [...row.cells].sort((a,b) => a-b) });
  try {
    const result = deduce(local.map(normalize), normalize(global), tier, { left: limit, deadline: Infinity });
    return { status: result.facts.size ? 'progress' : 'stuck', ...result };
  } catch (error) {
    return { status: failure(error), facts: new Map<number, boolean>(), used: 0 };
  }
}

function equations(visible: Int8Array, size: number, total: number) {
  const local: Constraint[] = [];
  const global: Constraint = { cells: [], count: total };
  for (let i = 0; i < visible.length; i++) {
    let count = visible[i]!;
    if (count === -1) global.cells.push(i);
    else if (count === -2) global.count--;
    else if (count > 0) {
      const cells: number[] = [];
      for (const j of neighbors(size, i)) {
        if (visible[j] === -1) cells.push(j);
        else if (visible[j] === -2) count--;
      }
      if (cells.length || count) local.push({ cells, count });
    }
  }
  return { local, global };
}

export function solveMine(size: number, mines: number[], first: number, tier: Tier,
  budget: Budget = { left: 20000, deadline: Infinity }) {
  const area = size * size;
  const board = new Int8Array(area);
  const visible = new Int8Array(area).fill(-1);
  let opened = 0;
  let used = 1;
  function reveal(cell: number) {
    const queue = [cell];
    while (queue.length) {
      const i = queue.pop()!;
      if (visible[i] !== -1) continue;
      if (board[i] === -1) throw conflict;
      visible[i] = board[i]!;
      opened++;
      if (!board[i]) queue.push(...neighbors(size, i));
    }
  }
  try {
    spend(budget);
    for (const i of mines) {
      if (!Number.isInteger(i) || board[i] !== 0) throw conflict;
      board[i] = -1;
    }
    for (const i of mines) {
      for (const j of neighbors(size, i)) if (board[j] !== -1) board[j] = board[j]! + 1;
    }
    if (board[first] !== 0) throw conflict;
    reveal(first);
    while (opened < area - mines.length) {
      const { local, global } = equations(visible, size, mines.length);
      const step = deduce(local, global, tier, budget);
      if (!step.facts.size) return { status: 'stuck', used };
      used = Math.max(used, step.used);
      for (const [i, mine] of step.facts) {
        if (mine) {
          if (board[i] !== -1) throw conflict;
          visible[i] = -2;
        } else reveal(i);
      }
    }
    return { status: 'solved', used };
  } catch (error) {
    return { status: failure(error), used };
  }
}
