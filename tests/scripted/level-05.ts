import { level05Bridge } from '../../src/levels/level-05-bridge.ts';
import { expandTape, type InputTape } from './tape.ts';

/**
 * Level 5: start the bridge's collapse countdown, swap to Night before it
 * falls, and keep running while the restored span carries the player across.
 */
export const level = level05Bridge;
export const levelNumber = 5;
export const tape: InputTape = expandTape([
  [90, { move: 1 }],
  [1, { move: 1, swapPressed: true }],
  [175, { move: 1 }],
]);
