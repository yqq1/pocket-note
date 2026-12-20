import { allowedTier, candidate, mineLevels, repeats, searchMine, seedAt, type MineSpec } from './mine-candidates.ts';
import { fallbackSeeds } from './mine-fallbacks.ts';

export function fallbackMine(spec: MineSpec, first: number, choice: number) {
  const { size, total, level } = spec;
  const index = mineLevels.findIndex(([s, t]) => s === size && t === total);
  const seeds = fallbackSeeds[size + '-' + total];
  // A legacy high level can use the easier tier verified for its original dimensions.
  if (seeds && index >= 0 && allowedTier(index + 1) <= allowedTier(level)) {
    for (let i = 0; i < 4; i++) {
      const n = seeds[first * 4 + (choice + i) % 4];
      if (n === undefined) continue;
      const mines = candidate(spec, first, seedAt(first, n));
      if (!repeats(mines, spec.previousMines)) return mines;
    }
  }
  throw Error('No verified mine layout for ' + [size, total, first, level]);
}

export function generateMine(spec: MineSpec, first: number, random = Math.random, milliseconds = 5) {
  const deadline = performance.now() + milliseconds;
  const seed = (Math.floor(random() * 2 ** 32) + spec.level * 977 + first) >>> 0;
  const result = searchMine(spec, first, seed, 16, deadline);
  return {
    mines: result.mines ?? fallbackMine(spec, first, (Math.floor(random() * 4) + spec.level) % 4),
    tried: result.tried,
    fallback: !result.mines,
  };
}
