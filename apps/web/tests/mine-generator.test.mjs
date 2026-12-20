import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedTier, mineLevels, searchMine, candidate } from '../src/lib/mine-candidates.ts';
import { solveMine } from '../src/lib/mine-solver.ts';
import { generateMine, fallbackMine } from '../src/lib/mine-generator.ts';

test('all 959 starts have four distinct verified fallbacks and exclude the last board', () => {
  let positions = 0;
  for (const [i,[size,total]] of mineLevels.entries()) {
    const spec = { size, total, level:i+1 };
    const tier = i < 3 ? 1 : i < 6 ? 2 : 3;
    for (let first = 0; first < size*size; first++) {
      const layouts = new Set();
      for (let choice=0; choice<4; choice++) {
        const mines = fallbackMine(spec, first, choice);
        assert.equal(mines.length,total);
        assert.equal(new Set(mines).size,total);
        assert(mines.every(m => m>=0 && m<size*size && (Math.abs(m%size-first%size)>1 ||
          Math.abs(Math.floor(m/size)-Math.floor(first/size))>1)));
        const result = solveMine(size,mines,first,tier);
        assert.equal(result.status,'solved');
        assert(result.used<=tier);
        layouts.add([...mines].sort((a,b)=>a-b).join(','));
        const retry = generateMine({...spec,previousMines:mines},first,()=>choice/4,0);
        assert(retry.fallback && !retry.tried);
        assert.notDeepEqual(new Set(retry.mines),new Set(mines));
      }
      assert.equal(layouts.size,4);
      positions++;
    }
  }
  assert.equal(positions,959);
});

test('zero budget handles legacy ninth level and levels above ten', () => {
  for (const spec of [{level:9,size:8,total:13},{level:101,size:16,total:56}]) {
    const {mines} = generateMine(spec,0,()=>0,0);
    assert.equal(mines.length,spec.total);
    assert.equal(solveMine(spec.size,mines,0,3).status,'solved');
  }
});

test('live generation validates exact candidates, rejects repeats and respects budgets', () => {
  for (const [i,[size,total]] of mineLevels.entries()) {
    const spec = { size, total, level:i+1 };
    assert.equal(searchMine(spec,0,1,20,0).mines,null);
    for (const first of [0,Math.floor(size/2)*(size+1),size*size-1]) {
      const result = searchMine(spec,first,577,5000,Infinity);
      assert(result.mines);
      assert.deepEqual(result.mines,candidate(spec,first,result.seed));
      assert.equal(solveMine(size,result.mines,first,allowedTier(i+1)).status,'solved');
      const retry = searchMine({...spec,previousMines:result.mines},first,result.seed,1,Infinity);
      assert.equal(retry.mines,null);
    }
  }
});
