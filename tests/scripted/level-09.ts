import { level09Knot } from '../../src/levels/level-09-knot.ts';
import { expandTape, type InputTape } from './tape.ts';

/**
 * Level 9: hold right down the shaft and across the crumbling span, swap once
 * at x = 14 so Night restores the span and retreats the patrol, then run in.
 */
export const level = level09Knot;
export const levelNumber = 9;
export const tape: InputTape = expandTape([
  [241, { move: 1 }],
  [1, { move: 1, swapPressed: true }],
  [114, { move: 1 }],
]);
