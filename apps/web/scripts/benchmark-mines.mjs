import assert from 'node:assert/strict';
import { allowedTier, mineLevels } from '../src/lib/mine-candidates.ts';
import { generateMine } from '../src/lib/mine-generator.ts';
import { solveMine } from '../src/lib/mine-solver.ts';

const count = 300;
const results = [];
function summary(level, rows) {
  const times = rows.map(r => r.ms).sort((a,b)=>a-b);
  const mean = values => +(values.reduce((a,b)=>a+b,0)/rows.length).toFixed(3);
  const fallback = rows.filter(r=>r.fallback).length;
  console.log(JSON.stringify({level, solved:rows.length, live:rows.length-fallback, fallback,
    candidates:mean(rows.map(r=>r.tried)), retries:mean(rows.map(r=>r.tried-Number(!r.fallback))),
    mean:mean(times), p95:+times[Math.ceil(rows.length*.95)-1].toFixed(3), max:+times.at(-1).toFixed(3),
    tiers:[1,2,3].map(t=>rows.filter(r=>r.used===t).length)}));
}

for (const [i,[size,total]] of mineLevels.entries()) {
  const spec = {level:i+1,size,total};
  for (let k=0;k<count;k++) {
    // Independent per-round inputs keep the sample sequence stable across timing differences.
    let seed = (i+1)*100003+k;
    const random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 2**32);
    random();
    const first = Math.floor(random()*size*size);
    const start = performance.now();
    const { mines, tried, fallback } = generateMine(spec,first,random);
    const ms = performance.now()-start;
    const { status, used } = solveMine(size,mines,first,allowedTier(spec.level));
    assert.equal(status,'solved');
    assert.equal(new Set(mines).size,total);
    assert.notDeepEqual(new Set(mines),new Set(spec.previousMines));
    results.push({ms,tried,fallback,used});
    spec.previousMines = mines;
  }
  summary(spec.level,results.slice(-count));
}
summary('all',results);
