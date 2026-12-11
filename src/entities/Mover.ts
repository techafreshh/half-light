import type { MoverDef, Rect, Vec2 } from '../levels/types.ts';
import type { MoverState, PlayerState } from '../sim/types.ts';

/** Movers advance on the same fixed 60 Hz clock as the rest of the sim. */
export const MOVER_TICKS_PER_SECOND = 60;
/** Missing or unusable periods fall back to a four-second round trip. */
export const MOVER_DEFAULT_PERIOD_TICKS = 240;

function nonNegative(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

/**
 * One complete there-and-back trip along the waypoint path, in ticks.
 * A hand-authored `periodTicks` wins over `periodSeconds` when present, so
 * defs written in the fixed-tick vocabulary of the acceptance criteria
 * resolve to the cycle they name instead of the default.
 */
export function moverPeriodTicks(
  def: Pick<MoverDef, 'periodSeconds'> & { periodTicks?: number },
): number {
  const authoredTicks = Math.trunc(nonNegative(def.periodTicks, 0));
  if (authoredTicks > 0) return authoredTicks;
  const seconds = nonNegative(def.periodSeconds, 0);
  const ticks = Math.round(seconds * MOVER_TICKS_PER_SECOND);
  return ticks > 0 ? ticks : MOVER_DEFAULT_PERIOD_TICKS;
}

export function moverStartPhaseTicks(
  def: Pick<MoverDef, 'phaseSeconds'> & { phaseTicks?: number },
): number {
  const authoredTicks = nonNegative(def.phaseTicks, Number.NaN);
  if (Number.isFinite(authoredTicks)) return Math.trunc(authoredTicks);
  return Math.round(
    nonNegative(def.phaseSeconds, 0) * MOVER_TICKS_PER_SECOND,
  );
}

/** Wrap any phase into the mover's repeating cycle. */
export function normalizeMoverPhase(
  def: Pick<MoverDef, 'periodSeconds'>,
  phaseTicks: number,
): number {
  const period = moverPeriodTicks(def);
  const phase = Number.isFinite(phaseTicks) ? phaseTicks : 0;
  return ((phase % period) + period) % period;
}

/**
 * Position at a phase in the cycle. The path is traversed to its final
 * waypoint over the first half of the period and retraced over the second
 * half, so a complete period starts and ends at the first waypoint.
 */
export function sampleMoverPosition(
  def: Pick<MoverDef, 'waypoints' | 'rect' | 'periodSeconds'> & {
    periodTicks?: number;
    /** Enemy-style path alias some hand-authored defs use for waypoints. */
    path?: readonly Vec2[];
  },
  phaseTicks: number,
): Vec2 {
  const authored =
    Array.isArray(def.waypoints) && def.waypoints.length > 0
      ? def.waypoints
      : Array.isArray(def.path) && def.path.length > 0
        ? def.path
        : null;
  const points =
    authored ?? [{ x: def.rect?.x ?? 0, y: def.rect?.y ?? 0 }];
  if (points.length === 1) return { x: points[0].x, y: points[0].y };

  const phase = normalizeMoverPhase(def, phaseTicks);
  const cycle = phase / moverPeriodTicks(def);
  const outward = cycle <= 0.5 ? cycle * 2 : (1 - cycle) * 2;

  let totalLength = 0;
  const lengths: number[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const length = Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    );
    lengths.push(length);
    totalLength += length;
  }
  if (totalLength <= 0) return { x: points[0].x, y: points[0].y };

  let remaining = outward * totalLength;
  for (let index = 0; index < lengths.length; index += 1) {
    const length = lengths[index];
    if (remaining <= length || index === lengths.length - 1) {
      const t = length > 0 ? Math.min(1, remaining / length) : 0;
      const from = points[index];
      const to = points[index + 1];
      return {
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
      };
    }
    remaining -= length;
  }
  return { x: points[points.length - 1].x, y: points[points.length - 1].y };
}

export function createMoverState(def: MoverDef): MoverState {
  const phaseTicks = normalizeMoverPhase(def, moverStartPhaseTicks(def));
  const position = sampleMoverPosition(def, phaseTicks);
  return {
    id: def.id,
    x: position.x,
    y: position.y,
    phaseTicks,
  };
}

export function createMoverStates(
  defsOrLevel: readonly MoverDef[] | { movers?: readonly MoverDef[] },
): MoverState[] {
  const levelLike = defsOrLevel as { movers?: readonly MoverDef[] };
  const defs = Array.isArray(defsOrLevel)
    ? defsOrLevel
    : (levelLike?.movers ?? []);
  return defs.map((def) => createMoverState(def));
}

/**
 * Advance a mover in place. Its position and phase both live in the
 * rewindable state, so a Night snapshot restores the exact point in the cycle.
 */
export function advanceMover(
  state: MoverState,
  def: MoverDef,
  ticks = 1,
): MoverState {
  const step = Number.isFinite(ticks) ? Math.trunc(ticks) : 1;
  const current = Number.isFinite(state.phaseTicks)
    ? (state.phaseTicks as number)
    : moverStartPhaseTicks(def);
  const phaseTicks = normalizeMoverPhase(def, current + step);
  const position = sampleMoverPosition(def, phaseTicks);
  state.x = position.x;
  state.y = position.y;
  state.phaseTicks = phaseTicks;
  return state;
}

export interface MoverStepOptions {
  mode?: 'day' | 'night';
  /** Whole ticks to travel; `dt` seconds converts at the 60Hz sim rate. */
  ticks?: number;
  dt?: number;
}

/**
 * Advance every mover in a world (or a single mover state) one step.
 * Day travels forward along the path; Night travels the same ticks
 * backward, mirroring how `stepProjectiles` reverses paths in Night. The
 * Sim itself restores Night positions from snapshots, so this exists for
 * callers that step entity state directly.
 */
export function stepMovers(
  worldOrState: { movers: MoverState[] } | MoverState,
  levelOrDef?:
    | { movers?: readonly MoverDef[] }
    | MoverDef
    | readonly MoverDef[],
  options?: MoverStepOptions | 'day' | 'night',
): MoverState[] {
  const resolved: MoverStepOptions =
    typeof options === 'string' ? { mode: options } : (options ?? {});
  const direction = resolved.mode === 'night' ? -1 : 1;
  const magnitude = Number.isFinite(resolved.ticks)
    ? Math.trunc(resolved.ticks as number)
    : Number.isFinite(resolved.dt)
      ? Math.round((resolved.dt as number) * MOVER_TICKS_PER_SECOND)
      : 1;
  const step = direction * magnitude;
  const isWorld =
    typeof worldOrState === 'object' &&
    worldOrState !== null &&
    Array.isArray((worldOrState as { movers?: unknown }).movers);
  const states = isWorld
    ? (worldOrState as { movers: MoverState[] }).movers
    : [worldOrState as MoverState];
  const defs: readonly MoverDef[] = Array.isArray(levelOrDef)
    ? levelOrDef
    : Array.isArray(
          (levelOrDef as { movers?: unknown } | undefined)?.movers,
        )
      ? ((levelOrDef as { movers: readonly MoverDef[] }).movers ?? [])
      : levelOrDef &&
          typeof levelOrDef === 'object' &&
          'rect' in levelOrDef
        ? [levelOrDef as MoverDef]
        : [];
  for (const state of states) {
    const def = defs.find((candidate) => candidate.id === state.id);
    if (def) advanceMover(state, def, step);
  }
  return states;
}

/** Collision/render rect: waypoint positions are the rect's bottom-left. */
export function moverRect(
  def: Pick<MoverDef, 'rect'>,
  state: Pick<MoverState, 'x' | 'y'>,
): Rect {
  return {
    x: state.x,
    y: state.y,
    width: def.rect?.width ?? 1,
    height: def.rect?.height ?? 0.4,
  };
}

/** A grounded rider's feet may sit this far from the platform top. */
export const MOVER_RIDE_TOLERANCE = 0.06;

/** Collision box plus ground flag, with `x`/`y` at the bottom-left corner. */
export interface MoverRider {
  x: number;
  y: number;
  width: number;
  height: number;
  grounded: boolean;
}

/** True while the rider's feet are on the mover's top surface. */
export function riderOnMover(
  rider: MoverRider,
  def: Pick<MoverDef, 'rect'>,
  state: Pick<MoverState, 'x' | 'y'>,
  tolerance = MOVER_RIDE_TOLERANCE,
): boolean {
  if (!rider.grounded) return false;
  const rect = moverRect(def, state);
  return (
    Math.abs(rider.y - (rect.y + rect.height)) <= tolerance &&
    rider.x + rider.width > rect.x &&
    rider.x < rect.x + rect.width
  );
}

/**
 * Carry a rider by the mover's full displacement this tick. Applying both
 * axes is what keeps a lift rider aboard while it travels vertically.
 */
export function carryPlayerWithMover(
  player: Pick<PlayerState, 'x' | 'y'>,
  before: Pick<MoverState, 'x' | 'y'>,
  after: Pick<MoverState, 'x' | 'y'>,
): void {
  player.x += after.x - before.x;
  player.y += after.y - before.y;
}

/** Aliases for vocabulary used by other entity modules and callers. */
export const createMover = createMoverState;
export const stepMover = advanceMover;
export const updateMover = advanceMover;
export const moverPosition = sampleMoverPosition;
export const getMoverPosition = sampleMoverPosition;
export const updateMovers = stepMovers;
