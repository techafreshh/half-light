import type { ChaserDef, LevelDef, Rect, Vec2 } from '../levels/types.ts';
import { SIM_TICK_RATE } from '../sim/Player.ts';
import type {
  ChaserState,
  GameMode,
  PlayerState,
  SimState,
} from '../sim/types.ts';
import { overlaps, playerAabb } from '../sim/World.ts';

/**
 * Contact box in tile units. The finale shape is taller than the player so it
 * reads as a wall of dark rather than a creature that can be jumped over.
 */
export const CHASER_WIDTH = 1.2;
export const CHASER_HEIGHT = 2.4;

/** The chaser advances on the same fixed clock as every other entity. */
export const CHASER_TICKS_PER_SECOND = SIM_TICK_RATE;

/** Slow enough that a running player outruns it, fast enough to punish stops. */
export const DEFAULT_CHASER_SPEED = 4.5;

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function chaserStart(def: Pick<ChaserDef, 'start'>): Vec2 {
  return {
    x: finiteOr(def.start?.x, 0),
    y: finiteOr(def.start?.y, 0),
  };
}

function chaserDirection(def: Pick<ChaserDef, 'direction'>): -1 | 1 {
  return def.direction === -1 ? -1 : 1;
}

/** Tiles per second along its line; invalid speeds fall back, never stop. */
export function chaserSpeedTilesPerSecond(
  def: Pick<ChaserDef, 'speedTilesPerSecond'>,
): number {
  const speed = finiteOr(def.speedTilesPerSecond, 0);
  return speed > 0 ? speed : DEFAULT_CHASER_SPEED;
}

/**
 * Position is a pure function of the integer tick clock, like enemies, but
 * the clock only ever counts up: there is no Night retrace for this body.
 */
export function sampleChaserPosition(
  def: Pick<ChaserDef, 'start' | 'speedTilesPerSecond' | 'direction'>,
  ticks: number,
): Vec2 {
  const start = chaserStart(def);
  const travel =
    (Math.max(0, finiteOr(ticks, 0)) * chaserSpeedTilesPerSecond(def)) /
    CHASER_TICKS_PER_SECOND;
  return {
    x: start.x + chaserDirection(def) * travel,
    y: start.y,
  };
}

/** Recover the forward-only tick clock from a hand-built position. */
export function chaserTicksAt(
  def: Pick<ChaserDef, 'start' | 'speedTilesPerSecond' | 'direction'>,
  x: number,
): number {
  const start = chaserStart(def);
  const speed = chaserSpeedTilesPerSecond(def);
  const signedDistance = (finiteOr(x, start.x) - start.x) * chaserDirection(def);
  return Math.max(0, (signedDistance / speed) * CHASER_TICKS_PER_SECOND);
}

/** Resolve a ChaserDef, a LevelDef carrying one, or nothing. */
function resolveChaserDef(
  source?: ChaserDef | Pick<LevelDef, 'chaser'> | null,
): ChaserDef | null {
  if (!source || typeof source !== 'object') return null;
  if ('start' in source) return source as ChaserDef;
  const nested = (source as Pick<LevelDef, 'chaser'>).chaser;
  return nested ?? null;
}

/** Tick 0 sits at the authored start; levels without a chaser yield null. */
export function createChaserState(
  source?: ChaserDef | Pick<LevelDef, 'chaser'> | null,
): ChaserState | null {
  const def = resolveChaserDef(source);
  if (!def) return null;
  const position = sampleChaserPosition(def, 0);
  return {
    id: def.id,
    x: position.x,
    y: position.y,
    direction: chaserDirection(def),
    ticks: 0,
  };
}

function resolveChaserTicks(
  state: Pick<ChaserState, 'x' | 'ticks'>,
  def: Pick<ChaserDef, 'start' | 'speedTilesPerSecond' | 'direction'>,
): number {
  if (typeof state.ticks === 'number' && Number.isFinite(state.ticks)) {
    return Math.max(0, state.ticks);
  }
  return chaserTicksAt(def, state.x);
}

/**
 * Advance (never retreat) along the chaser's line. Negative or Night-flavoured
 * requests are clamped to a forward step so no caller can rewind the finale.
 */
export function advanceChaser(
  state: ChaserState,
  def: ChaserDef,
  ticks = 1,
): ChaserState {
  const step = Number.isFinite(ticks) ? Math.abs(Math.trunc(ticks)) : 0;
  const current = resolveChaserTicks(state, def);
  const next = current + step;
  const position = sampleChaserPosition(def, next);
  state.x = position.x;
  state.y = position.y;
  state.direction = chaserDirection(def);
  state.ticks = next;
  return state;
}

/** Options form of the entity step arguments; mode is intentionally ignored. */
export interface ChaserStepOptions {
  mode?: GameMode;
  ticks?: number;
  tickCount?: number;
  /** Seconds to travel; converted at the fixed 60 Hz rate. */
  dt?: number;
}

export type ChaserStepArg = GameMode | number | ChaserStepOptions;

function resolveChaserStep(argument?: ChaserStepArg): number {
  if (argument === undefined) return 1;
  if (typeof argument === 'string') return 1;
  if (typeof argument === 'number') {
    return Number.isFinite(argument) ? Math.abs(Math.trunc(argument)) : 0;
  }
  const options = argument as ChaserStepOptions;
  const authored = options.ticks ?? options.tickCount;
  if (typeof authored === 'number' && Number.isFinite(authored)) {
    return Math.abs(Math.trunc(authored));
  }
  if (typeof options.dt === 'number' && Number.isFinite(options.dt)) {
    return Math.abs(Math.round(options.dt * CHASER_TICKS_PER_SECOND));
  }
  return 1;
}

/**
 * Advance the chaser regardless of the current layer. `mode` is accepted for
 * symmetry with the enemy API and discarded: Night advances this body too.
 */
export function stepChaser(
  state: ChaserState,
  def: ChaserDef,
  argument?: ChaserStepArg,
): ChaserState {
  return advanceChaser(state, def, resolveChaserStep(argument));
}

/** Advance the single chaser held by a SimState when the level authors one. */
export function updateChaser(
  state: SimState,
  level: Pick<LevelDef, 'chaser'>,
  argument?: ChaserStepArg,
): ChaserState | null {
  const def = resolveChaserDef(level);
  if (!def) {
    state.persistent.chaser = null;
    return null;
  }
  state.persistent.chaser ??= createChaserState(def);
  const chaser = state.persistent.chaser;
  if (!chaser) return null;
  return stepChaser(chaser, def, argument);
}

/** Contact rect with the bottom-left origin authored level rects use. */
export function chaserRect(
  chaser: Pick<ChaserState, 'x' | 'y'>,
  width: number = CHASER_WIDTH,
  height: number = CHASER_HEIGHT,
): Rect {
  return {
    x: chaser.x - width / 2,
    y: chaser.y - height / 2,
    width,
    height,
  };
}

export function chaserOverlapsPlayer(
  chaser: Pick<ChaserState, 'x' | 'y'>,
  player: PlayerState,
): boolean {
  return overlaps(chaserRect(chaser), playerAabb(player));
}

export function playerTouchesChaser(
  player: PlayerState,
  chaser: Pick<ChaserState, 'x' | 'y'>,
): boolean {
  return chaserOverlapsPlayer(chaser, player);
}

/** The chaser when it touches the player, otherwise null. */
export function findChaserHit(
  chaser: ChaserState | null | undefined,
  player: PlayerState,
): ChaserState | null {
  if (!chaser) return null;
  return chaserOverlapsPlayer(chaser, player) ? chaser : null;
}

/**
 * Contact is lethal in both layers. Returns the chaser only on the transition
 * into death, so a tick loop emits `ChaserCaught` once. Sim also owns the
 * freeze-frame respawn and emits the event itself.
 */
export function killPlayerByChaser(state: SimState): ChaserState | null {
  if (state.status !== 'playing') return null;
  const hit = findChaserHit(state.persistent.chaser, state.persistent.player);
  if (!hit) return null;
  state.status = 'dead';
  state.persistent.deaths += 1;
  return hit;
}

/** Runtime mirror of the chaser contract for validators and JS probes. */
export const Chaser = {
  width: CHASER_WIDTH,
  height: CHASER_HEIGHT,
  ticksPerSecond: CHASER_TICKS_PER_SECOND,
  defaultSpeed: DEFAULT_CHASER_SPEED,
  speed: chaserSpeedTilesPerSecond,
  positionAt: sampleChaserPosition,
  ticksAt: chaserTicksAt,
  create: createChaserState,
  step: stepChaser,
  advance: advanceChaser,
  update: updateChaser,
  rect: chaserRect,
  overlaps: chaserOverlapsPlayer,
  touches: playerTouchesChaser,
  hit: findChaserHit,
  kill: killPlayerByChaser,
} as const;

export const createChaser = createChaserState;
export const createInitialChaser = createChaserState;
export const chaserPosition = sampleChaserPosition;
export const sampleChaser = sampleChaserPosition;
export const getChaserPosition = sampleChaserPosition;
export const chaserXAt = (
  def: Pick<ChaserDef, 'start' | 'speedTilesPerSecond' | 'direction'>,
  ticks: number,
): number => sampleChaserPosition(def, ticks).x;
export const stepChaserState = stepChaser;
export const advanceChaserState = advanceChaser;
export const moveChaser = advanceChaser;
export const chaserAabb = chaserRect;
export const chaserHit = findChaserHit;
export const chaserHitsPlayer = findChaserHit;
export const chaserCollision = chaserOverlapsPlayer;
export const hitPlayerWithChaser = killPlayerByChaser;
export const applyChaserHit = killPlayerByChaser;

export default Chaser;
