import type { LevelDef } from './types.ts';
import {
  levelAssistCheckpoint,
  levelCheckpointsFor,
} from './types.ts';
import { level01Swap } from './level-01-swap.ts';
import { level02Momentum } from './level-02-momentum.ts';
import { level03Elevator } from './level-03-elevator.ts';
import { level04Stalker } from './level-04-stalker.ts';
import { level05Bridge } from './level-05-bridge.ts';
import { level06Cannon } from './level-06-cannon.ts';
import { level07Window } from './level-07-window.ts';
import { level08Chain } from './level-08-chain.ts';
import { level09Knot } from './level-09-knot.ts';
import { level10Finale } from './level-10-finale.ts';

export { level01Swap, level1Swap, LEVEL_01_SWAP } from './level-01-swap.ts';
export {
  level02Momentum,
  level2Momentum,
  LEVEL_02_MOMENTUM,
} from './level-02-momentum.ts';
export {
  level03Elevator,
  level3Elevator,
  LEVEL_03_ELEVATOR,
  LEVEL_03_THE_ELEVATOR,
} from './level-03-elevator.ts';
export {
  level04Stalker,
  level4Stalker,
  LEVEL_04_STALKER,
  LEVEL_04_THE_STALKER,
} from './level-04-stalker.ts';
export {
  level05Bridge,
  level5Bridge,
  LEVEL_05_BRIDGE,
  LEVEL_05_THE_BRIDGE,
} from './level-05-bridge.ts';
export {
  level06Cannon,
  level6Cannon,
  LEVEL_06_CANNON,
  LEVEL_06_THE_CANNON,
} from './level-06-cannon.ts';
export {
  level07Window,
  level7Window,
  LEVEL_07_WINDOW,
  LEVEL_07_THE_WINDOW,
} from './level-07-window.ts';
export {
  level08Chain,
  level8Chain,
  LEVEL_08_CHAIN,
  LEVEL_08_THE_CHAIN,
} from './level-08-chain.ts';
export {
  level09Knot,
  level9Knot,
  LEVEL_09_KNOT,
  LEVEL_09_THE_KNOT,
} from './level-09-knot.ts';
export {
  level10Finale,
  level10TheFinale,
  LEVEL_10_FINALE,
  LEVEL_10_THE_FINALE,
} from './level-10-finale.ts';

export interface LevelEntry {
  /** 1-based level number; the grid and save progress use the same ordinal. */
  readonly level: number;
  readonly id: string;
  readonly name: string;
  /** Authored level data, or null while the level is still a shell slot. */
  readonly def: LevelDef | null;
}

export type LevelRef = number | string;

/** Re-exported so probes can resolve the Assist point from the registry. */
export {
  assistCheckpointFor,
  checkpointsForAssist,
  effectiveCheckpoints,
  extraCheckpointFor,
  getAssistCheckpoint,
  levelAssistCheckpoint,
  levelCheckpointsFor,
} from './types.ts';

/**
 * The alternate checkpoint a level enables under Assist, if it authors one.
 * Kept here as a convenience for callers holding a registry id rather than
 * the level object itself.
 */
export function assistCheckpointForLevel(
  ref: LevelRef,
): { x: number; y: number } | null {
  return levelAssistCheckpoint(getLevelDef(ref));
}

/** Ordered checkpoints for a registry level with the Assist point appended. */
export function checkpointsForLevel(
  ref: LevelRef,
  assist: boolean,
): { x: number; y: number }[] {
  const level = getLevelDef(ref);
  return level ? levelCheckpointsFor(level, assist) : [];
}

/**
 * Ordered 1-10 registry. Ids and names match the shipped level grid, and only
 * authored levels carry a def; unlocking is linear in the same order.
 */
export const LEVEL_REGISTRY: readonly LevelEntry[] = [
  { level: 1, id: 'level-01-swap', name: 'Swap', def: level01Swap },
  { level: 2, id: 'level-02-momentum', name: 'Momentum', def: level02Momentum },
  { level: 3, id: 'level-03-the-elevator', name: 'The elevator', def: level03Elevator },
  { level: 4, id: 'level-04-the-stalker', name: 'The stalker', def: level04Stalker },
  { level: 5, id: 'level-05-the-bridge', name: 'The bridge', def: level05Bridge },
  { level: 6, id: 'level-06-the-cannon', name: 'The cannon', def: level06Cannon },
  { level: 7, id: 'level-07-the-window', name: 'The window', def: level07Window },
  { level: 8, id: 'level-08-the-chain', name: 'The chain', def: level08Chain },
  { level: 9, id: 'level-09-the-knot', name: 'The knot', def: level09Knot },
  { level: 10, id: 'level-10-the-finale', name: 'The finale', def: level10Finale },
];

export const LEVELS = LEVEL_REGISTRY;
export const LEVEL_COUNT = LEVEL_REGISTRY.length;
export const LEVEL_DEFS: readonly (LevelDef | null)[] = LEVEL_REGISTRY.map(
  (entry) => entry.def,
);

/** Resolve a 1-based level number or a level id to its registry ordinal. */
export function levelNumber(ref: LevelRef): number | null {
  if (typeof ref === 'number') {
    if (!Number.isInteger(ref) || ref < 1 || ref > LEVEL_COUNT) return null;
    return ref;
  }
  const entry = LEVEL_REGISTRY.find((candidate) => candidate.id === ref);
  return entry ? entry.level : null;
}

export function getLevelEntry(ref: LevelRef): LevelEntry | null {
  const number = levelNumber(ref);
  return number === null ? null : LEVEL_REGISTRY[number - 1] ?? null;
}

/** Authored data for a level, or null while it is still a shell placeholder. */
export function getLevelDef(ref: LevelRef): LevelDef | null {
  return getLevelEntry(ref)?.def ?? null;
}

/** Linear locks: level N is open once progress has unlocked through N. */
export function isLevelUnlocked(ref: LevelRef, unlockedTo: number): boolean {
  const number = levelNumber(ref);
  if (number === null) return false;
  const unlocked = Number.isFinite(unlockedTo) ? Math.floor(unlockedTo) : 1;
  return number <= Math.max(1, unlocked);
}

/** The next level id in order, or null after the finale. */
export function nextLevelId(ref: LevelRef): string | null {
  const number = levelNumber(ref);
  if (number === null || number >= LEVEL_COUNT) return null;
  return LEVEL_REGISTRY[number].id;
}

export const getLevel = getLevelEntry;
export const isUnlocked = isLevelUnlocked;
export const nextLevel = nextLevelId;
