import {
  levelAssistCheckpoint,
  levelCheckpointsFor,
  type LevelDef,
  type Rect,
  type Vec2,
} from '../levels/types.ts';
import type { PlayerState, SimState } from '../sim/types.ts';
import { overlaps, playerAabb } from '../sim/World.ts';

/** Generous touch box around an authored checkpoint point. */
export const CHECKPOINT_WIDTH = 1.2;
export const CHECKPOINT_HEIGHT = 2.2;
export const CHECKPOINT_RADIUS = CHECKPOINT_WIDTH / 2;

export function checkpointId(index: number): string {
  return `checkpoint-${Math.max(0, Math.trunc(index))}`;
}

export function qualifiedCheckpointId(levelId: string, index: number): string {
  return `${levelId}:${checkpointId(index)}`;
}

export function checkpointRect(
  point: Vec2,
  width: number = CHECKPOINT_WIDTH,
  height: number = CHECKPOINT_HEIGHT,
): Rect {
  return {
    x: point.x - width / 2,
    y: point.y - height / 2,
    width,
    height,
  };
}

export function playerTouchesCheckpoint(
  player: PlayerState,
  point: Vec2,
): boolean {
  return overlaps(playerAabb(player), checkpointRect(point));
}

/** Accept `2`, `"2"`, `"checkpoint-2"` and `"level-01:checkpoint-2"`. */
export function parseCheckpointIndex(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const match = /(?:^|:)(?:checkpoint-)?(\d+)$/.exec(value);
  if (!match) return null;
  const index = Number.parseInt(match[1], 10);
  return Number.isInteger(index) && index >= 0 ? index : null;
}

type CheckpointArg = string | number;

/** Resolve `(state, index)`, `(state, id)` or `(state, levelId, index)`. */
function resolveCheckpointArgs(
  first: CheckpointArg,
  second?: CheckpointArg,
): { index: number | null; id: string; levelId: string | null } {
  if (typeof second === 'number') {
    return {
      index: second,
      id: checkpointId(second),
      levelId: typeof first === 'string' ? first : null,
    };
  }
  const index = parseCheckpointIndex(first);
  return {
    index,
    id: index === null ? String(first) : checkpointId(index),
    levelId: typeof second === 'string' ? second : null,
  };
}

export function isCheckpointActive(
  state: SimState,
  indexOrId: CheckpointArg,
  levelId?: string,
): boolean;
export function isCheckpointActive(
  state: SimState,
  levelId: string,
  index: number,
): boolean;
export function isCheckpointActive(
  state: SimState,
  indexOrIdOrLevelId: CheckpointArg,
  levelIdOrIndex?: CheckpointArg,
): boolean {
  const target = resolveCheckpointArgs(indexOrIdOrLevelId, levelIdOrIndex);
  if (target.index === null) {
    return state.persistent.activatedCheckpoints.includes(target.id);
  }
  const ids = new Set([
    checkpointId(target.index),
    String(target.index),
    ...(target.levelId
      ? [
          qualifiedCheckpointId(target.levelId, target.index),
          `${target.levelId}:${target.index}`,
        ]
      : []),
  ]);
  return state.persistent.activatedCheckpoints.some((id) => ids.has(id));
}

/**
 * Mark a checkpoint active. Persistent by construction; the caller stores the
 * world snapshot it wants to restore on death. True only on first touch.
 */
export function activateCheckpoint(
  state: SimState,
  indexOrId: CheckpointArg,
  levelId?: string,
): boolean;
export function activateCheckpoint(
  state: SimState,
  levelId: string,
  index: number,
): boolean;
export function activateCheckpoint(
  state: SimState,
  indexOrIdOrLevelId: CheckpointArg,
  levelIdOrIndex?: CheckpointArg,
): boolean {
  if (isCheckpointActive(state, indexOrIdOrLevelId, levelIdOrIndex as never)) {
    return false;
  }
  const target = resolveCheckpointArgs(indexOrIdOrLevelId, levelIdOrIndex);
  state.persistent.activatedCheckpoints.push(target.id);
  return true;
}

/** Last checkpoint touched, or null when the run is still on its spawn. */
export function lastCheckpointIndex(state: SimState): number | null {
  const activated = state.persistent.activatedCheckpoints;
  for (let cursor = activated.length - 1; cursor >= 0; cursor -= 1) {
    const index = parseCheckpointIndex(activated[cursor]);
    if (index !== null) return index;
  }
  return null;
}

/**
 * Respawn point: the most recently touched checkpoint, else the level spawn.
 * Out-of-range ids fall back to spawn instead of returning an undefined point.
 */
export function checkpointPosition(
  state: SimState,
  level: Pick<LevelDef, 'spawn' | 'checkpoints'>,
): Vec2 {
  const index = lastCheckpointIndex(state);
  if (index === null) return { x: level.spawn.x, y: level.spawn.y };
  const point = level.checkpoints[index];
  if (!point) return { x: level.spawn.x, y: level.spawn.y };
  return { x: point.x, y: point.y };
}

export function activeCheckpoint(
  state: SimState,
  level: Pick<LevelDef, 'spawn' | 'checkpoints'>,
): { index: number | null; position: Vec2 } {
  const index = lastCheckpointIndex(state);
  return { index, position: checkpointPosition(state, level) };
}

/** The level's Assist-only checkpoint, or null when it does not define one. */
export function assistCheckpoint(
  level: Partial<LevelDef> | null | undefined,
): Vec2 | null {
  return levelAssistCheckpoint(level);
}

/** Ordered checkpoints as the sim sees them with Assist on or off. */
export function checkpointsForAssist(
  level: Pick<LevelDef, 'checkpoints'> & Partial<LevelDef>,
  assist: boolean,
): Vec2[] {
  return levelCheckpointsFor(level, assist);
}

export const extraCheckpoint = assistCheckpoint;
export const alternateCheckpoint = assistCheckpoint;
export const effectiveCheckpoints = checkpointsForAssist;

export const isCheckpointReached = isCheckpointActive;
export const touchCheckpoint = activateCheckpoint;

export const Checkpoint = {
  width: CHECKPOINT_WIDTH,
  height: CHECKPOINT_HEIGHT,
  id: checkpointId,
  qualifiedId: qualifiedCheckpointId,
  rect: checkpointRect,
  touches: playerTouchesCheckpoint,
  parseIndex: parseCheckpointIndex,
  isActive: isCheckpointActive,
  activate: activateCheckpoint,
  lastIndex: lastCheckpointIndex,
  position: checkpointPosition,
  assist: assistCheckpoint,
  extra: assistCheckpoint,
  forAssist: checkpointsForAssist,
} as const;

export default Checkpoint;
