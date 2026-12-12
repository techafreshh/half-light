import type { LevelDef } from '../../src/levels/types.ts';
import type { InputTape } from './tape.ts';
import * as level01 from './level-01.ts';
import * as level02 from './level-02.ts';
import * as level03 from './level-03.ts';
import * as level04 from './level-04.ts';
import * as level05 from './level-05.ts';
import * as level06 from './level-06.ts';
import * as level07 from './level-07.ts';
import * as level08 from './level-08.ts';
import * as level09 from './level-09.ts';
import * as level10 from './level-10.ts';

export interface ScriptedLevel {
  levelNumber: number;
  level: LevelDef;
  tape: InputTape;
}

/** Ordered Level 1-10 completion tapes used by the determinism gate. */
export const SCRIPTED_LEVELS: readonly ScriptedLevel[] = [
  level01,
  level02,
  level03,
  level04,
  level05,
  level06,
  level07,
  level08,
  level09,
  level10,
].map((entry) => ({
  levelNumber: entry.levelNumber,
  level: entry.level,
  tape: entry.tape,
}));

export { level01, level02, level03, level04, level05, level06, level07, level08, level09, level10 };
