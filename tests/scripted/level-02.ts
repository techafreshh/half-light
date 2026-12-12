import { level02Momentum } from '../../src/levels/level-02-momentum.ts';
import { expandTape, type InputTape } from './tape.ts';

/**
 * Level 2: jump off the left shelf, swap on the 16th airborne tick so Night
 * pulls the sliding platform back under the arc, land, then jump to the goal.
 */
export const level = level02Momentum;
export const levelNumber = 2;
export const tape: InputTape = expandTape([
  [37, { move: 1 }],
  [1, { move: 1, jumpPressed: true, jumpHeld: true }],
  [15, { move: 1, jumpHeld: true }],
  [1, { move: 1, jumpHeld: true, swapPressed: true }],
  [8, { move: 1, jumpHeld: true }],
  [5, { move: 1 }],
  [1, { move: 1, jumpPressed: true, jumpHeld: true }],
  [24, { move: 1, jumpHeld: true }],
  [31, { move: 1 }],
]);
