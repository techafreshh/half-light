import type {
  CrumbleDef,
  LevelDef,
  SolidDef,
} from '../levels/types.ts';
import { SIM_TICK_RATE } from '../sim/Player.ts';
import type {
  CrumbleState,
  GameMode,
  PlayerState,
  RewindableState,
} from '../sim/types.ts';
import { overlaps, playerAabb } from '../sim/World.ts';

/** A level that omits the delay still gets the design's two-second bridge. */
export const DEFAULT_COLLAPSE_SECONDS = 2;
/** Feet probe: a player resting exactly on the top edge is still "stepping". */
export const CRUMBLE_CONTACT_PROBE = 0.08;

/** Convert authored seconds to fixed ticks, rounding to the nearest tick. */
export function secondsToTicks(
  seconds: number | undefined,
  fallbackSeconds: number,
): number {
  const value =
    typeof seconds === 'number' && Number.isFinite(seconds)
      ? seconds
      : fallbackSeconds;
  return Math.max(0, Math.round(value * SIM_TICK_RATE));
}

/** Tick-based delay spellings hand-authored defs may use instead of seconds. */
export interface CrumbleTickFields {
  collapseDelayTicks?: number;
  delayTicks?: number;
  collapseTicks?: number;
  restoreDelayTicks?: number;
  restoreTicks?: number;
}

function tickField(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : null;
}

export function collapseTicks(
  def: Pick<CrumbleDef, 'collapseDelaySeconds'> & CrumbleTickFields,
): number {
  // A hand-authored tick count wins over seconds, as in `moverPeriodTicks`,
  // so defs written in the fixed-tick vocabulary resolve to the delay named.
  const authored =
    tickField(def.collapseDelayTicks) ??
    tickField(def.delayTicks) ??
    tickField(def.collapseTicks);
  return authored ?? secondsToTicks(def.collapseDelaySeconds, DEFAULT_COLLAPSE_SECONDS);
}

export function restoreTicks(
  def: Pick<CrumbleDef, 'restoreDelaySeconds'> & CrumbleTickFields,
): number {
  const authored =
    tickField(def.restoreDelayTicks) ?? tickField(def.restoreTicks);
  return authored ?? secondsToTicks(def.restoreDelaySeconds, 0);
}

/** Crumbles exist only in their authored layer; `both` is the default. */
export function isCrumbleInMode(
  def: Pick<CrumbleDef, 'mode'>,
  mode: GameMode,
): boolean {
  const defMode = def.mode ?? 'both';
  return defMode === 'both' || defMode === mode;
}

/**
 * A crumble blocks movement until its integrity is exhausted. The collapsed
 * flag is the terminal state and wins over a stale non-zero integrity.
 */
export function isCrumbleCollidable(state: CrumbleState): boolean {
  return !state.collapsed && state.integrity > 0;
}

export function createCrumbleState(def: CrumbleDef): CrumbleState {
  return {
    id: def.id,
    integrity: 1,
    collapsed: false,
    triggered: false,
    elapsedTicks: 0,
    goneTicks: 0,
  };
}

export function createCrumbleStates(
  defsOrLevel: readonly CrumbleDef[] | Pick<LevelDef, 'crumbles'>,
): CrumbleState[] {
  const levelLike = defsOrLevel as { crumbles?: readonly CrumbleDef[] };
  const defs = Array.isArray(defsOrLevel)
    ? defsOrLevel
    : (levelLike?.crumbles ?? []);
  return defs.map(createCrumbleState);
}

/** Solid contribution of an intact crumble, bottom-left rect convention. */
export function crumbleSolid(def: CrumbleDef): SolidDef {
  return {
    x: def.rect.x,
    y: def.rect.y,
    width: def.rect.width,
    height: def.rect.height,
    mode: def.mode ?? 'both',
  };
}

/** Collidable crumble rects for the current layer, ready for `World`. */
export function crumbleSolids(
  world: RewindableState,
  level: Pick<LevelDef, 'crumbles'>,
  mode: GameMode,
): SolidDef[] {
  const solids: SolidDef[] = [];
  for (const def of level.crumbles) {
    if (!isCrumbleInMode(def, mode)) continue;
    const state = world.crumbles.find((candidate) => candidate.id === def.id);
    if (!state || !isCrumbleCollidable(state)) continue;
    solids.push(crumbleSolid(def));
  }
  return solids;
}

/**
 * Contact is read from a downward probe so the exact top-edge touch of a
 * grounded player counts; an AABB overlap alone misses a player standing on it.
 */
export function isPlayerOnCrumble(
  player: PlayerState,
  def: Pick<CrumbleDef, 'rect'>,
): boolean {
  const box = playerAabb(player);
  // Feet below the rect are passing underneath, not stepping on top.
  if (box.y < def.rect.y) return false;
  if (box.y > def.rect.y + def.rect.height + CRUMBLE_CONTACT_PROBE) return false;
  return overlaps(
    {
      x: box.x,
      y: box.y - CRUMBLE_CONTACT_PROBE,
      width: box.width,
      height: box.height + CRUMBLE_CONTACT_PROBE,
    },
    def.rect,
  );
}

function resetCrumble(state: CrumbleState): void {
  state.integrity = 1;
  state.collapsed = false;
  state.triggered = false;
  state.elapsedTicks = 0;
  state.goneTicks = 0;
}

/** Integrity drains with the countdown: 1 intact, 0 at the collapse tick. */
function integrityFor(elapsedTicks: number, delayTicks: number): number {
  if (delayTicks <= 0) return 0;
  return Math.max(0, 1 - elapsedTicks / delayTicks);
}

/** Options form of the entity step arguments; negative ticks retrace. */
export interface CrumbleStepOptions {
  player?: PlayerState | null;
  mode?: GameMode;
  ticks?: number;
  tickCount?: number;
}

type CrumbleStepArg =
  | PlayerState
  | null
  | GameMode
  | number
  | CrumbleStepOptions;

/**
 * Accept the canonical `(player, mode)` pair plus the mover-style spellings:
 * a bare mode string, an options object, or a tick count (negative steps
 * retrace in Night, mirroring `advanceMover`).
 */
function resolveCrumbleStepArgs(
  playerArg: CrumbleStepArg | undefined,
  modeArg: GameMode | number | CrumbleStepOptions | undefined,
  ticksArg: number | undefined,
): { player: PlayerState | null; mode: GameMode; ticks: number } {
  let player: PlayerState | null = null;
  let mode: GameMode = 'day';
  let ticks = 1;
  const apply = (arg: CrumbleStepArg | GameMode | number | CrumbleStepOptions | undefined): void => {
    if (arg === undefined || arg === null) return;
    if (typeof arg === 'string') {
      mode = arg;
      return;
    }
    if (typeof arg === 'number') {
      if (Number.isFinite(arg)) ticks = Math.trunc(arg);
      return;
    }
    const record = arg as Record<string, unknown>;
    if (typeof record.x === 'number' || typeof record.y === 'number') {
      player = arg as PlayerState;
      return;
    }
    const options = arg as CrumbleStepOptions;
    if (options.player !== undefined) player = options.player;
    if (options.mode) mode = options.mode;
    const count = options.ticks ?? options.tickCount;
    if (typeof count === 'number' && Number.isFinite(count)) {
      ticks = Math.trunc(count);
    }
  };
  apply(playerArg);
  apply(modeArg);
  if (typeof ticksArg === 'number' && Number.isFinite(ticksArg)) {
    ticks = Math.trunc(ticksArg);
  }
  return { player, mode, ticks };
}

/**
 * Advance one tick. Day: contact arms the collapse, integrity drains over
 * `collapseDelaySeconds` to zero, and the crumble stops colliding. Night:
 * the countdown rewinds one tick, restoring integrity backward — the same
 * retrace `Projectile` plays for direct callers, while `Sim` (which owns a
 * RewindBuffer) skips this branch and reads the restored frame instead.
 */
function stepCrumbleTick(
  state: CrumbleState,
  def: CrumbleDef,
  player: PlayerState | null,
  mode: GameMode,
): void {
  if (!isCrumbleInMode(def, mode)) return;
  const nightDelay = collapseTicks(def);

  if (mode === 'night') {
    const elapsed = Math.max(0, (state.elapsedTicks ?? 0) - 1);
    state.elapsedTicks = elapsed;
    state.goneTicks = 0;
    if (elapsed === 0) {
      state.integrity = 1;
      state.collapsed = false;
      state.triggered = false;
      return;
    }
    if (elapsed < nightDelay) state.collapsed = false;
    state.integrity = state.collapsed
      ? 0
      : integrityFor(elapsed, nightDelay);
    return;
  }

  if (state.collapsed) {
    const restore = restoreTicks(def);
    if (restore <= 0) return;
    const gone = (state.goneTicks ?? 0) + 1;
    if (gone < restore) {
      state.goneTicks = gone;
      return;
    }
    resetCrumble(state);
    // A player still standing on a reassembled crumble re-arms it at once.
    if (player && isPlayerOnCrumble(player, def)) state.triggered = true;
    return;
  }

  if (player && isPlayerOnCrumble(player, def)) state.triggered = true;
  if (!state.triggered) return;

  const delay = collapseTicks(def);
  const elapsed = Math.min(delay, (state.elapsedTicks ?? 0) + 1);
  state.elapsedTicks = elapsed;
  state.integrity = integrityFor(elapsed, delay);
  if (delay <= 0 || elapsed >= delay) {
    state.integrity = 0;
    state.collapsed = true;
    state.goneTicks = 0;
  }
}

/**
 * Advance a crumble by one tick by default. Accepts `(state, def, player,
 * mode)` plus the mover-style forms: a bare mode string, an options object,
 * or a signed tick count — negative counts retrace backward in Night.
 */
export function stepCrumble(
  state: CrumbleState,
  def: CrumbleDef & CrumbleTickFields,
  playerArg?: CrumbleStepArg,
  modeArg?: GameMode | number | CrumbleStepOptions,
  ticksArg?: number,
): CrumbleState {
  const { player, mode, ticks } = resolveCrumbleStepArgs(playerArg, modeArg, ticksArg);
  const steps = Number.isFinite(ticks) ? Math.trunc(ticks) : 1;
  const stepMode: GameMode = steps < 0 ? 'night' : mode;
  for (let index = 0; index < Math.abs(steps); index += 1) {
    stepCrumbleTick(state, def, player, stepMode);
  }
  return state;
}

/** Apply each level crumble to its matching runtime state. */
export function updateCrumbles(
  world: RewindableState,
  levelOrDefs: Pick<LevelDef, 'crumbles'> | readonly CrumbleDef[],
  playerArg?: CrumbleStepArg,
  modeArg?: GameMode | number | CrumbleStepOptions,
  ticksArg?: number,
): RewindableState {
  const levelLike = levelOrDefs as { crumbles?: readonly CrumbleDef[] };
  const defs = Array.isArray(levelOrDefs)
    ? levelOrDefs
    : (levelLike?.crumbles ?? []);
  const { player, mode, ticks } = resolveCrumbleStepArgs(playerArg, modeArg, ticksArg);
  for (const def of defs) {
    const state = world.crumbles.find((candidate) => candidate.id === def.id);
    if (!state) continue;
    stepCrumble(state, def, player, mode, ticks);
  }
  return world;
}

/** Runtime mirror of the crumble contract for validators and JS probes. */
export const Crumble = {
  defaultCollapseSeconds: DEFAULT_COLLAPSE_SECONDS,
  contactProbe: CRUMBLE_CONTACT_PROBE,
  collapseTicks,
  restoreTicks,
  inMode: isCrumbleInMode,
  collidable: isCrumbleCollidable,
  create: createCrumbleState,
  createAll: createCrumbleStates,
  solid: crumbleSolid,
  solids: crumbleSolids,
  onPlayer: isPlayerOnCrumble,
  step: stepCrumble,
  advance: stepCrumble,
  update: updateCrumbles,
  stepAll: updateCrumbles,
} as const;

export const stepCrumbleState = stepCrumble;
export const tickCrumble = stepCrumble;
export const advanceCrumble = stepCrumble;
export const updateCrumble = updateCrumbles;
export const stepCrumbles = updateCrumbles;
export const crumbleCollision = isCrumbleCollidable;

export default Crumble;
