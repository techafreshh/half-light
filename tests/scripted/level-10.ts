import { level10Finale } from '../../src/levels/level-10-finale.ts';
import { expandTape, type InputTape } from './tape.ts';

/** Level 10: the escape is a straight run; the chaser never touches Day. */
export const level = level10Finale;
export const levelNumber = 10;
export const tape: InputTape = expandTape([[422, { move: 1 }]]);
