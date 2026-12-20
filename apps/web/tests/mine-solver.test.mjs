import test from 'node:test';
import assert from 'node:assert/strict';
import { infer, solveMine } from '../src/lib/mine-solver.ts';

const row = (cells, count) => ({ cells, count });
const all = row([0,1,2,3,4,5], 3);
test('direct, global, duplicate and conflicting constraints', () => {
  for (const n of [0,2]) {
    const result = infer([row([0,1], n)], all, 1);
    assert.deepEqual([...result.facts], [[0,!!n],[1,!!n]]);
    assert.deepEqual([...infer([], row([0,1], n), 1).facts], [[0,!!n],[1,!!n]]);
  }
  for (const rows of [[row([0],-1)], [row([1],2)], [row([1],1),row([1],0)],
    [row([2,0,1],1),row([1,0,2],2)], [row([0,1,2,3],4)]]) {
    assert.equal(infer(rows,all,1).status,'contradiction');
  }
});

test('subset differences, derived rows, tier boundaries and one-level contradiction', () => {
  for (const n of [1,2]) {
    const rows = [row([0,1],1), row([0,1,2],n)];
    assert.equal(infer(rows,all,1).status,'stuck');
    assert.equal(infer(rows,all,2).facts.get(2), n === 2);
  }
  const chain = [row([0,1],1),row([0,1,2,3],2),row([2,3,4],1)];
  assert.equal(infer(chain,all,2).facts.get(4),false);
  const rows = [row([0,1],1),row([1,2],1),row([0,2,3],1)];
  assert.equal(infer(rows,all,2).status,'stuck');
  assert.equal(infer(rows,all,3).facts.get(0),false);
  const inverse = rows.map(r=>row(r.cells,r.cells.length-r.count));
  assert.equal(infer(inverse,all,3).facts.get(0),true);
  assert.equal(infer(rows,all,3,4).status,'budget');
  assert.equal(infer([row([0,1],1)],all,3).status,'stuck');
  assert.equal(solveMine(5,[4,10,11,15],18,3,{left:0,deadline:Infinity}).status,'budget');
});

test('level 2: identical visible clues cannot distinguish 15 and 20', () => {
  const boards = [[10,4,15,11],[10,4,20,11]];
  const shown = Array.from({length:25},(_,i)=>i).filter(i=>boards.every(b=>!b.includes(i)));
  assert.equal(shown.length,20);
  const clues = b => shown.map(i=>b.filter(j=>Math.abs(i%5-j%5)<=1 &&
    Math.abs(Math.floor(i/5)-Math.floor(j/5))<=1).length);
  assert.deepEqual(...boards.map(clues));
  for (const b of boards) for (const tier of [1,2,3]) {
    assert.equal(solveMine(5,b,18,tier).status,'stuck');
  }
  assert.equal(infer([row([15,20],1)],row([15,20],1),3).status,'stuck');
});

test('independent oracle: every deduction holds in every matching six-cell assignment', () => {
  const masks = Array.from({length:64},(_,i)=>i);
  const bit = (mask,i) => Boolean(mask & (1<<i));
  const cells = mask => all.cells.filter(i=>bit(mask,i));
  const count = (mask,group) => group.filter(i=>bit(mask,i)).length;
  let checked = 0;
  for (let k=1;k<=1000;k++) {
    const answer = k%64;
    const rows = [3,7,17,29].map(f=>{
      const group = cells((k*f+f*f)%63+1);
      return row(group,count(answer,group));
    });
    const global = row(all.cells,cells(answer).length);
    const models = masks.filter(m=>[...rows,global].every(r=>count(m,r.cells)===r.count));
    for (const tier of [1,2,3]) {
      const result = infer(rows,global,tier);
      assert.notEqual(result.status,'contradiction');
      for (const [i,mine] of result.facts) {
        assert(models.every(m=>bit(m,i)===mine));
        checked++;
      }
    }
  }
  assert(checked>5000);
});
