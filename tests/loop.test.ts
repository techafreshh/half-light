import test from 'node:test';
import assert from 'node:assert/strict';
import LoopModule, {
  FIXED_STEP_SECONDS,
  Loop,
  MAX_FRAME_SECONDS,
  TICK_RATE,
  advanceAccumulator,
  startLoop,
} from '../src/game/Loop.ts';

test('the fixed step is exactly 60 Hz', () => {
  assert.equal(TICK_RATE, 60);
  assert.equal(FIXED_STEP_SECONDS, 1 / 60);
});

test('Loop runtime mirror exposes the starter', () => {
  assert.equal(Loop.start, startLoop);
  assert.equal(LoopModule, startLoop);
  assert.equal(Loop.TICK_RATE, 60);
});

test('one second of wall time in normal frames produces 60 ticks', () => {
  let accumulator = 0;
  let ticks = 0;
  for (let frame = 0; frame < 60; frame += 1) {
    const advance = advanceAccumulator(accumulator, FIXED_STEP_SECONDS);
    accumulator = advance.accumulator;
    ticks += advance.ticks;
  }
  assert.equal(ticks, 60);
  assert.ok(accumulator >= 0 && accumulator < FIXED_STEP_SECONDS);
});

test('partial frames accumulate instead of losing time', () => {
  const first = advanceAccumulator(0, 1 / 120);
  assert.equal(first.ticks, 0);
  assert.equal(first.alpha, 0.5);

  const second = advanceAccumulator(first.accumulator, 1 / 120);
  assert.equal(second.ticks, 1);
  assert.equal(second.alpha, 0);
});

test('long stalls are clamped to the maximum catch-up frame', () => {
  const advance = advanceAccumulator(0, 10);
  assert.equal(advance.ticks, Math.round(MAX_FRAME_SECONDS / FIXED_STEP_SECONDS));
});

test('negative elapsed time cannot move the clock backwards', () => {
  const advance = advanceAccumulator(0.01, -1);
  assert.equal(advance.ticks, 0);
  assert.equal(advance.accumulator, 0.01);
});
