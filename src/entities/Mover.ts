import type { MoverDef, Rect, Vec2 } from '../levels/types.ts';
import type { MoverState } from '../sim/types.ts';

/** Movers advance on the same fixed 60 Hz clock as the rest of the sim. */
export const MOVER_TICKS_PER_SECOND = 60;
/** Missing or unusable periods fall back to a four-second round trip. */
export const MOVER_DEFAULT_PERIOD_TICKS = 240;

function nonNegative(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

/** One complete there-and-back trip along the waypoint path, in ticks. */
export function moverPeriodTicks(
  def: Pick<MoverDef, 'periodSeconds'>,
): number {
  const seconds = nonNegative(def.periodSeconds, 0);
  const ticks = Math.round(seconds * MOVER_TICKS_PER_SECOND);
  return ticks > 0 ? ticks : MOVER_DEFAULT_PERIOD_TICKS;
}

export function moverStartPhaseTicks(
  def: Pick<MoverDef, 'phaseSeconds'>,
): number {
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
  def: Pick<MoverDef, 'waypoints' | 'rect' | 'periodSeconds'>,
  phaseTicks: number,
): Vec2 {
  const points =
    Array.isArray(def.waypoints) && def.waypoints.length > 0
      ? def.waypoints
      : [{ x: def.rect?.x ?? 0, y: def.rect?.y ?? 0 }];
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
  defs: readonly MoverDef[],
): MoverState[] {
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
