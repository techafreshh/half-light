import { level08Chain } from '../../src/levels/level-08-chain.ts';
import { expandTape, type InputTape } from './tape.ts';

/**
 * Level 8: three jump-and-swap beats past the alternating layer walls, then a
 * plain final hop from the last shrinking platform onto the far shelf.
 */
export const level = level08Chain;
export const levelNumber = 8;
export const tape: InputTape = expandTape([
  [61, { move: 1 }],
  [1, { move: 1, jumpPressed: true, jumpHeld: true }],
  [4, { move: 1, jumpHeld: true }],
  [1, { move: 1, jumpHeld: true, swapPressed: true }],
  [19, { move: 1, jumpHeld: true }],
  [25, { move: 1 }],
  [1, { move: 1, jumpPressed: true, jumpHeld: true }],
  [2, { move: 1, jumpHeld: true }],
  [1, { move: 1, jumpHeld: true, swapPressed: true }],
  [21, { move: 1, jumpHeld: true }],
  [21, { move: 1 }],
  [1, { move: 1, jumpPressed: true, jumpHeld: true }],
  [3, { move: 1, jumpHeld: true }],
  [1, { move: 1, jumpHeld: true, swapPressed: true }],
  [20, { move: 1, jumpHeld: true }],
  [36, { move: 1 }],
  [1, { move: 1, jumpPressed: true, jumpHeld: true }],
  [24, { move: 1, jumpHeld: true }],
  [36, { move: 1 }],
]);
