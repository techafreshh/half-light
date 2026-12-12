import { level01Swap } from '../../src/levels/level-01-swap.ts';
import { expandTape, type InputTape } from './tape.ts';

/**
 * Level 1: run into the Day wall, swap once, then jump each Night stair.
 * The jump presses are the wall stops the recorded run actually hit.
 */
export const level = level01Swap;
export const levelNumber = 1;
export const tape: InputTape = expandTape([
  [51, { move: 1 }],
  [1, { move: 1, swapPressed: true }],
  [7, { move: 1 }],
  [1, { move: 1, jumpPressed: true, jumpHeld: true }],
  [24, { move: 1, jumpHeld: true }],
  [11, { move: 1 }],
  [1, { move: 1, jumpPressed: true, jumpHeld: true }],
  [24, { move: 1, jumpHeld: true }],
  [3, { move: 1 }],
  [1, { move: 1, jumpPressed: true, jumpHeld: true }],
  [8, { move: 1, jumpHeld: true }],
]);
