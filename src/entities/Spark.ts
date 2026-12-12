import type { LevelDef, Rect, Vec2 } from '../levels/types.ts';
import type { PlayerState, SimState } from '../sim/types.ts';
import { overlaps, playerAabb } from '../sim/World.ts';

/** Spark hitbox is forgiving: the player may clip its glow without centring. */
export const SPARK_SIZE = 0.6;
export const SPARK_RADIUS = SPARK_SIZE / 2;
/** The design contract puts exactly three hidden sparks in every level. */
export const SPARKS_PER_LEVEL = 3;
export const SPARK_MASK_MAX = (1 << SPARKS_PER_LEVEL) - 1;

/** Stable per-level id; the level is implied by whose SimState holds it. */
export function sparkId(index: number): string {
  return `spark-${Math.max(0, Math.trunc(index))}`;
}

/** Namespaced form accepted by save files and cross-level debug surfaces. */
export function qualifiedSparkId(levelId: string, index: number): string {
  return `${levelId}:${sparkId(index)}`;
}

export function sparkRect(
  spark: Vec2,
  size: number = SPARK_SIZE,
): Rect {
  const side = Number.isFinite(size) && size > 0 ? size : SPARK_SIZE;
  return {
    x: spark.x - side / 2,
    y: spark.y - side / 2,
    width: side,
    height: side,
  };
}

export function playerTouchesSpark(
  player: PlayerState,
  spark: Vec2,
  size: number = SPARK_SIZE,
): boolean {
  return overlaps(playerAabb(player), sparkRect(spark, size));
}

/** Accept `2`, `"2"`, `"spark-2"` and `"level-01:spark-2"`. */
export function parseSparkIndex(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value !== 'string') return null;
  const match = /(?:^|:)(?:spark-)?(\d+)$/.exec(value);
  if (!match) return null;
  const index = Number.parseInt(match[1], 10);
  return Number.isInteger(index) && index >= 0 ? index : null;
}

function collectedIds(state: SimState): string[] {
  return state.persistent.collectedSparks;
}

/**
 * A spark is permanent progress: it lives in `persistent.collectedSparks`, so
 * no rewind path can remove it. The id may be canonical, numeric or namespaced.
 */
export function isSparkCollected(
  state: SimState,
  indexOrId: number | string,
  levelId?: string,
): boolean {
  const index = parseSparkIndex(indexOrId);
  if (index === null) return collectedIds(state).includes(String(indexOrId));
  const ids = new Set([
    sparkId(index),
    String(index),
    ...(levelId
      ? [qualifiedSparkId(levelId, index), `${levelId}:${index}`]
      : []),
  ]);
  return collectedIds(state).some((id) => ids.has(id));
}

/**
 * Record one collected spark. Returns true only on the collecting tick, so a
 * tick loop emits `SparkCollected` exactly once. Canonical storage is
 * `spark-<index>`; both `collectSpark(state, index)` and
 * `collectSpark(state, levelId, index)` are accepted.
 */
export function collectSpark(
  state: SimState,
  indexOrId: number | string,
  levelId?: string,
): boolean;
export function collectSpark(
  state: SimState,
  levelId: string,
  index: number,
): boolean;
export function collectSpark(
  state: SimState,
  indexOrIdOrLevelId: number | string,
  levelIdOrIndex?: string | number,
): boolean {
  let index: number | null;
  let id: string;
  if (typeof indexOrIdOrLevelId === 'number') {
    index = indexOrIdOrLevelId;
    id = sparkId(index);
  } else if (typeof levelIdOrIndex === 'number') {
    index = levelIdOrIndex;
    id = sparkId(index);
  } else {
    index = parseSparkIndex(indexOrIdOrLevelId);
    id = index === null ? indexOrIdOrLevelId : sparkId(index);
  }
  if (isSparkCollected(state, id)) return false;
  collectedIds(state).push(id);
  return true;
}

/** Bitmask of the three sparks (bit 0 = first), matching the save schema. */
export function sparkMask(state: SimState, levelId?: string): number {
  const mask = new Set<number>();
  for (const id of collectedIds(state)) {
    const index = parseSparkIndex(id);
    if (index === null || index >= SPARKS_PER_LEVEL) continue;
    // A namespaced id for another level must not leak into this level's mask.
    const separator = typeof id === 'string' ? id.lastIndexOf(':') : -1;
    const prefix = separator > 0 ? id.slice(0, separator) : '';
    if (levelId && prefix && prefix !== levelId) continue;
    mask.add(index);
  }
  let bits = 0;
  for (const index of mask) bits |= 1 << index;
  return bits & SPARK_MASK_MAX;
}

/**
 * First uncollected bit in a spark mask, or null when all three are held.
 * Repeated no-arg spark grants walk 0 -> 1 -> 2 through this, so a second
 * call cannot retry an index that is already collected.
 */
export function nextSparkIndex(mask: number): number | null {
  const bits = normalizeMask(mask);
  for (let index = 0; index < SPARKS_PER_LEVEL; index += 1) {
    if ((bits & (1 << index)) === 0) return index;
  }
  return null;
}

/**
 * Collect the lowest uncollected spark for this state (and level), returning
 * false when the mask is full. Reuses collectSpark, so the canonical
 * `spark-<index>` id and the first-grant-only return value are unchanged.
 */
export function collectNextSpark(state: SimState, levelId?: string): boolean {
  const index = nextSparkIndex(sparkMask(state, levelId));
  return index === null ? false : collectSpark(state, index, levelId);
}

/** Canonical ids for a stored bitmask, without mutating any state. */
export function sparkIdsFromMask(mask: number): string[] {
  const bits = normalizeMask(mask);
  const ids: string[] = [];
  for (let index = 0; index < SPARKS_PER_LEVEL; index += 1) {
    if (bits & (1 << index)) ids.push(sparkId(index));
  }
  return ids;
}

/** Restore a level's saved mask into persistent state without duplicating ids. */
export function applySparkMask(
  state: SimState,
  mask: number,
  levelId?: string,
): string[] {
  for (const index of sparkIdsFromMask(mask)) {
    if (!isSparkCollected(state, index, levelId)) {
      collectedIds(state).push(index);
    }
  }
  return collectedIds(state);
}

function normalizeMask(mask: number): number {
  if (!Number.isFinite(mask)) return 0;
  return Math.trunc(mask) & SPARK_MASK_MAX;
}

export { sparkIdsFromMask as sparksFromMask };
export const setSparkMask = applySparkMask;
export const touchSpark = collectSpark;

/** Level helpers keep Sim free of index bookkeeping. */
export function levelSparks(level: Pick<LevelDef, 'sparks'>): Vec2[] {
  return level.sparks;
}

export const Spark = {
  size: SPARK_SIZE,
  perLevel: SPARKS_PER_LEVEL,
  id: sparkId,
  qualifiedId: qualifiedSparkId,
  rect: sparkRect,
  touches: playerTouchesSpark,
  parseIndex: parseSparkIndex,
  isCollected: isSparkCollected,
  collect: collectSpark,
  mask: sparkMask,
  fromMask: sparkIdsFromMask,
  applyMask: applySparkMask,
} as const;

export default Spark;
