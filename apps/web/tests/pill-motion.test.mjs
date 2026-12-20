import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLiquidPillState,
  pointerXToPosition,
  resolveReleaseIndex,
  stepCriticallyDamped,
} from '../src/lib/pill-motion.ts';

const EQUAL_4 = [
  { left: 4, width: 60 },
  { left: 68, width: 60 },
  { left: 132, width: 60 },
  { left: 196, width: 60 },
];

const UNEQUAL_3 = [
  { left: 4, width: 92 }, // 跟随系统
  { left: 100, width: 58 }, // 浅色
  { left: 162, width: 58 }, // 深色
];

test('computeLiquidPillState snaps exactly to equal and unequal slots at integers', () => {
  for (let i = 0; i < EQUAL_4.length; i += 1) {
    const res = computeLiquidPillState(i, EQUAL_4);
    assert.equal(res.left, EQUAL_4[i].left);
    assert.equal(res.width, EQUAL_4[i].width);
    assert.equal(res.proximities[i], 1);
  }

  for (let i = 0; i < UNEQUAL_3.length; i += 1) {
    const res = computeLiquidPillState(i, UNEQUAL_3);
    assert.equal(res.left, UNEQUAL_3[i].left);
    assert.equal(res.width, UNEQUAL_3[i].width);
    assert.equal(res.proximities[i], 1);
  }
});

test('computeLiquidPillState stretches smoothly mid-transition without exceeding outer bounds', () => {
  const mid = computeLiquidPillState(0.5, EQUAL_4);
  assert(mid.width > 60, `Expected liquid stretch > 60px, got ${mid.width}`);
  assert(mid.left >= EQUAL_4[0].left, 'Left edge must stay inside first slot');
  assert(
    mid.left + mid.width <= EQUAL_4[1].left + EQUAL_4[1].width,
    'Right edge must stay inside second slot during 0 -> 1 move',
  );
  assert(Math.abs(mid.proximities[0] - 0.5) < 1e-6);
  assert(Math.abs(mid.proximities[1] - 0.5) < 1e-6);
  assert.equal(mid.proximities[2], 0);

  const q1 = computeLiquidPillState(0.25, EQUAL_4);
  const q3 = computeLiquidPillState(0.75, EQUAL_4);
  assert(q1.width > 60 && q1.width < mid.width, 'Quarter-way stretch < midpoint stretch');
  assert(Math.abs(q1.width - q3.width) < 1e-6, 'Stretch curve should be symmetric');
});

test('pointerXToPosition interpolates centers and clamps out-of-range coordinates', () => {
  assert.equal(pointerXToPosition(-20, UNEQUAL_3), 0);
  assert.equal(pointerXToPosition(50, UNEQUAL_3), 0); // center of slot 0 (4 + 46)
  assert.equal(pointerXToPosition(129, UNEQUAL_3), 1); // center of slot 1 (100 + 29)
  assert.equal(pointerXToPosition(191, UNEQUAL_3), 2); // center of slot 2 (162 + 29)
  assert.equal(pointerXToPosition(999, UNEQUAL_3), 2);

  const mid = pointerXToPosition((50 + 129) / 2, UNEQUAL_3);
  assert(Math.abs(mid - 0.5) < 1e-6);
});

test('resolveReleaseIndex snaps back before midpoint and advances on midpoint or fast flick', () => {
  assert.equal(resolveReleaseIndex(0.35, 0, 0.4, 4), 0, 'slow drag under midpoint bounces back');
  assert.equal(resolveReleaseIndex(0.55, 0, 0.3, 4), 1, 'drag past midpoint switches forward');
  assert.equal(resolveReleaseIndex(0.22, 0, 2.8, 4), 1, 'fast flick forward steps +1');
  assert.equal(resolveReleaseIndex(1.78, 2, -2.6, 4), 1, 'fast flick backward steps -1');
  assert.equal(resolveReleaseIndex(-0.5, 0, -5, 4), 0, 'clamps at 0');
  assert.equal(resolveReleaseIndex(3.6, 3, 5, 4), 3, 'clamps at last index');
});

test('stepCriticallyDamped converges cleanly to target without overshoot', () => {
  let maxVal = -Infinity;
  for (let t = 0; t <= 0.4; t += 0.016) {
    const step = stepCriticallyDamped(2, 2, 0, t, 24);
    maxVal = Math.max(maxVal, step.value);
    assert(step.value <= 2.0001, `Unexpected overshoot: ${step.value}`);
  }
  assert.equal(stepCriticallyDamped(2, 2, 0, 0.4, 24).done, true);
  assert(maxVal > 1.99);
});
