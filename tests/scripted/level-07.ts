import { level07Window } from '../../src/levels/level-07-window.ts';
import { expandTape, type InputTape } from './tape.ts';

/**
 * Level 7: fill the six-second history against the Day shutter, swap, then
 * follow the rewound corridor to the goal with more than 300 ticks of age.
 */
export const level = level07Window;
export const levelNumber = 7;
export const tape: InputTape = expandTape([
  [420, { move: 1 }],
  [1, { move: 1, swapPressed: true }],
  [339, { move: 1 }],
]);
