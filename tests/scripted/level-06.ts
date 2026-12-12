import { level06Cannon } from '../../src/levels/level-06-cannon.ts';
import { expandTape, type InputTape } from './tape.ts';

/** Level 6: the bullet lane sits above the floor, so a straight run is safe. */
export const level = level06Cannon;
export const levelNumber = 6;
export const tape: InputTape = expandTape([[129, { move: 1 }]]);
