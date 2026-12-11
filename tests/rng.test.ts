import test from 'node:test';
import assert from 'node:assert/strict';
import Rng, {
  createRng,
  mulberry32,
  seededRng,
  type RandomSource,
} from '../src/sim/rng.ts';

test('same seed produces the same first ten values', () => {
  const first = createRng(1234);
  const second = seededRng(1234);
  assert.deepEqual(first.take(10), second.take(10));
});

test('Rng class and default export share the seeded sequence', () => {
  const fromFactory: RandomSource = createRng(1234);
  const fromClass = new Rng(1234);
  assert.deepEqual(fromFactory.take(10), fromClass.take(10));
});

test('mulberry32 factory matches the Rng sequence', () => {
  const next = mulberry32(1234);
  const rng = createRng(1234);
  const values = Array.from({ length: 10 }, () => next());
  assert.deepEqual(values, rng.take(10));
});

test('values stay in [0, 1) and different seeds diverge', () => {
  const values = createRng(1234).take(100);
  for (const value of values) {
    assert.ok(value >= 0 && value < 1, `value ${value} outside [0, 1)`);
  }
  assert.notDeepEqual(values, createRng(4321).take(100));
});

test('snapshot and restore make a rewindable RNG stream', () => {
  const rng = createRng(1234);
  rng.take(4);
  const saved = rng.snapshot();
  const expected = rng.take(10);

  rng.restore(saved);
  assert.deepEqual(rng.take(10), expected);

  const copy = rng.clone();
  assert.deepEqual(copy.take(10), rng.take(10));
});
