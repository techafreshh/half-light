import { level03Elevator } from '../../src/levels/level-03-elevator.ts';
import { expandTape, type InputTape } from './tape.ts';

/**
 * Level 3: ride the Day lift down for 150 ticks, swap at the bottom, then
 * hold right while Night carries the lift (and rider) back to the exit.
 */
export const level = level03Elevator;
export const levelNumber = 3;
export const tape: InputTape = expandTape([
  [150, {}],
  [1, { swapPressed: true }],
  [154, { move: 1 }],
]);
