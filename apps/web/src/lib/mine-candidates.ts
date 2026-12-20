import { neighbors, solveMine, type Tier } from './mine-solver.ts';

export const mineLevels = [
  [5, 3], [5, 4], [6, 6], [7, 8], [8, 10], [8, 13],
  [10, 20], [12, 30], [14, 42], [16, 56],
] as const;

export type MineSpec = { level: number; size: number; total: number; previousMines?: number[] };

export function allowedTier(level: number): Tier {
  return level <= 3 ? 1 : level <= 6 ? 2 : 3;
}

// Keep this permutation stable: offline fallback seeds reproduce the same cells in a browser.
export function candidate({ size, total }: MineSpec, first: number, seed: number) {
  const cells: number[] = [];
  const adjacent = neighbors(size, first);
  for (let i = 0; i < size * size; i++) {
    if (i !== first && !adjacent.includes(i)) cells.push(i);
  }
  for (let i = 0; i < total; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = i + Math.floor(seed / 2 ** 32 * (cells.length - i));
    [cells[i], cells[j]] = [cells[j]!, cells[i]!];
  }
  return cells.slice(0, total);
}

export function repeats(mines: number[], previous?: number[]) {
  return previous && mines.length === previous.length && mines.every(i => previous.includes(i));
}

export function seedAt(seed: number, attempt: number) {
  return (seed + attempt * 0x9e3779b9) >>> 0;
}

export function searchMine(spec: MineSpec, first: number, seed: number, attempts: number, deadline: number) {
  const tier = allowedTier(spec.level);
  let tried = 0;
  while (tried < attempts && performance.now() < deadline) {
    const current = seedAt(seed, tried++);
    const mines = candidate(spec, first, current);
    if (repeats(mines, spec.previousMines)) continue;
    const result = solveMine(spec.size, mines, first, tier, { left: 20000, deadline });
    if (result.status === 'solved') return { mines, seed: current, tried };
  }
  return { mines: null, tried };
}
