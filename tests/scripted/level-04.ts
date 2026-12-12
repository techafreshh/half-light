import { level04Stalker } from '../../src/levels/level-04-stalker.ts';
import { expandTape, type InputTape } from './tape.ts';

/** Level 4: run for one second, then swap so Night retreats the stalker. */
export const level = level04Stalker;
export const levelNumber = 4;
export const tape: InputTape = expandTape([
  [60, { move: 1 }],
  [1, { move: 1, swapPressed: true }],
  [98, { move: 1 }],
]);
