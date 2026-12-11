import type { InputFrame, MoveAxis } from '../input/InputFrame.ts';
import type { LevelDef, SolidDef } from '../levels/types.ts';
import type { SimEvent } from './events.ts';
import type { GameMode, PlayerState } from './types.ts';
import { createInitialPlayerState } from './types.ts';
import {
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  World,
  playerAabb,
} from './World.ts';

/** The simulation runs on an integer 60 Hz clock; seconds never come from DOM. */
export const SIM_TICK_RATE = 60;
export const SIM_TICK_SECONDS = 1 / SIM_TICK_RATE;

export const RUN_SPEED = 9;
export const RUN_SPEED_TILES_PER_SECOND = RUN_SPEED;
/** Reaches top speed in two ticks, keeping a 60-tick run centred on 9 tiles. */
export const GROUND_ACCELERATION = 360;
export const AIR_CONTROL = 0.7;
export const AIR_ACCELERATION = GROUND_ACCELERATION * AIR_CONTROL;

export const JUMP_APEX_TILES = 3.2;
export const JUMP_RISE_GRAVITY = 90;
export const JUMP_FALL_GRAVITY = 135;
export const GRAVITY = JUMP_RISE_GRAVITY;
export const FAST_FALL_GRAVITY = JUMP_FALL_GRAVITY;
export const JUMP_VELOCITY = Math.sqrt(
  2 * JUMP_RISE_GRAVITY * JUMP_APEX_TILES,
);
export const JUMP_SPEED = JUMP_VELOCITY;
/** Releasing jump clamps upward speed to this, producing short hops. */
export const JUMP_CUT_SPEED = 8;
export const MAX_FALL_SPEED = 30;

export const COYOTE_TICKS = 6;
export const COYOTE_SECONDS = 0.1;
export const JUMP_BUFFER_TICKS = 7;
export const JUMP_BUFFER_SECONDS = 0.12;
export const SWAP_COOLDOWN_TICKS = 5;
export const SWAP_COOLDOWN_SECONDS = 0.08;

export { MAX_FALL_SPEED as TERMINAL_VELOCITY };
export { playerAabb, PLAYER_WIDTH, PLAYER_HEIGHT };

export interface PlayerTickResult {
  jumped: boolean;
  landed: boolean;
  swapped: boolean;
  grounded: boolean;
  hitX: boolean;
  hitY: boolean;
  ceiling: boolean;
}

export interface PlayerStepOptions {
  world?: World | Partial<LevelDef> | readonly SolidDef[];
  mode?: GameMode;
  dt?: number;
  /**
   * Set by `Sim`, which owns the mode flip and cooldown bookkeeping: whether
   * this tick's swap press was accepted. When omitted, `stepPlayer` manages
   * the swap cooldown itself from `PlayerState.swapCooldownTicks`.
   */
  swapAccepted?: boolean;
}

const FALLBACK_WORLD = new World();

function signAxis(value: unknown): MoveAxis {
  return typeof value === 'number' && Number.isFinite(value)
    ? value > 0
      ? 1
      : value < 0
        ? -1
        : 0
    : 0;
}

/**
 * Missing held-state on a press defaults to held so a bare press is a hop.
 * Canonical `InputFrame` fields win; `moveX`/`axis`, `left`/`right`, `jump`
 * and `swap` aliases are accepted for hand-built frames.
 */
export function normalizeInput(
  input: InputFrame | Partial<InputFrame> = {},
): InputFrame {
  const raw = input as Partial<InputFrame> & Record<string, unknown>;
  let move: MoveAxis = signAxis(raw.move);
  if (move === 0) move = signAxis(raw.moveX) || signAxis(raw.axis);
  if (move === 0 && raw.right) move = 1;
  if (move === 0 && raw.left) move = -1;
  const jumpPressed = Boolean(raw.jumpPressed ?? raw.jump);
  return {
    move,
    jumpPressed,
    jumpHeld:
      raw.jumpHeld === undefined ? jumpPressed : Boolean(raw.jumpHeld),
    swapPressed: Boolean(raw.swapPressed ?? raw.swap),
  };
}

export function createPlayerState(
  overrides: Partial<PlayerState> = {},
): PlayerState {
  return createInitialPlayerState(overrides);
}

/**
 * One tick's swap bookkeeping: age the cooldown, then accept a fresh press.
 * `Sim` and `Player` own the mode, so this returns the next mode instead of
 * mutating one and reports the decision so `stepPlayer` never deducts the
 * cooldown a second time.
 */
export function acceptSwap(
  state: PlayerState,
  mode: GameMode,
  input: InputFrame | Partial<InputFrame> = {},
): { mode: GameMode; swapped: boolean } {
  if (state.swapCooldownTicks > 0) state.swapCooldownTicks -= 1;
  const frame = normalizeInput(input);
  if (!frame.swapPressed || state.swapCooldownTicks !== 0) {
    return { mode, swapped: false };
  }
  state.swapCooldownTicks = SWAP_COOLDOWN_TICKS;
  return { mode: mode === 'day' ? 'night' : 'day', swapped: true };
}

function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(current + maxDelta, target);
  if (current > target) return Math.max(current - maxDelta, target);
  return target;
}

/** Accept a World, a plain LevelDef, a solids array, or nothing. */
function toWorld(value: unknown): World | undefined {
  if (value instanceof World) return value;
  if (Array.isArray(value)) return new World(value as readonly SolidDef[]);
  if (value && typeof value === 'object' && 'solids' in value) {
    return new World(value as Partial<LevelDef>);
  }
  return undefined;
}

type WorldArg =
  | World
  | PlayerStepOptions
  | GameMode
  | number
  | Partial<LevelDef>
  | readonly SolidDef[];

function resolveStepWorld(
  worldOrOptions?: WorldArg,
  modeOrDt?: GameMode | number | PlayerStepOptions,
  maybeDt?: number,
  fallbackMode: GameMode = 'day',
): { world: World; mode: GameMode; dt: number; swapAccepted?: boolean } {
  let world: World | undefined;
  let mode: GameMode = fallbackMode;
  let dt = SIM_TICK_SECONDS;
  let swapAccepted: boolean | undefined;

  if (Array.isArray(worldOrOptions)) {
    world = new World(worldOrOptions);
    if (typeof modeOrDt === 'string') mode = modeOrDt;
    else if (typeof modeOrDt === 'number') dt = modeOrDt;
    else if (modeOrDt && typeof modeOrDt === 'object') {
      mode = modeOrDt.mode ?? mode;
      dt = modeOrDt.dt ?? dt;
      swapAccepted = modeOrDt.swapAccepted;
    }
    if (typeof maybeDt === 'number') dt = maybeDt;
  } else if (worldOrOptions instanceof World) {
    world = worldOrOptions;
    if (typeof modeOrDt === 'string') mode = modeOrDt;
    else if (typeof modeOrDt === 'number') dt = modeOrDt;
    else if (modeOrDt && typeof modeOrDt === 'object') {
      mode = modeOrDt.mode ?? mode;
      dt = modeOrDt.dt ?? dt;
      swapAccepted = modeOrDt.swapAccepted;
    }
    if (typeof maybeDt === 'number') dt = maybeDt;
  } else if (typeof worldOrOptions === 'string') {
    mode = worldOrOptions;
    if (typeof modeOrDt === 'number') dt = modeOrDt;
    else if (modeOrDt && typeof modeOrDt === 'object') swapAccepted = modeOrDt.swapAccepted;
  } else if (typeof worldOrOptions === 'number') {
    dt = worldOrOptions;
    if (typeof modeOrDt === 'string') mode = modeOrDt;
    else if (modeOrDt && typeof modeOrDt === 'object') swapAccepted = modeOrDt.swapAccepted;
  } else if (worldOrOptions && typeof worldOrOptions === 'object') {
    // Either a PlayerStepOptions wrapper or a plain LevelDef passed directly.
    world =
      toWorld((worldOrOptions as PlayerStepOptions).world) ??
      toWorld(worldOrOptions);
    mode = (worldOrOptions as PlayerStepOptions).mode ?? fallbackMode;
    dt = (worldOrOptions as PlayerStepOptions).dt ?? SIM_TICK_SECONDS;
    swapAccepted = (worldOrOptions as PlayerStepOptions).swapAccepted;
  }

  return {
    world: world ?? FALLBACK_WORLD,
    mode,
    swapAccepted,
    dt: Number.isFinite(dt) && dt > 0 ? dt : SIM_TICK_SECONDS,
  };
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Advance the player exactly one fixed tick. Horizontal and vertical velocity
 * are integrated separately; `World` resolves the AABB one axis at a time.
 */
export function stepPlayer(
  state: PlayerState,
  input: InputFrame | Partial<InputFrame> = {},
  worldOrOptions?: WorldArg,
  modeOrDt?: GameMode | number | PlayerStepOptions,
  maybeDt?: number,
): PlayerTickResult {
  const frame = normalizeInput(input);
  const { world, mode, dt, swapAccepted } = resolveStepWorld(
    worldOrOptions,
    modeOrDt,
    maybeDt,
  );
  // Hand-built states may omit the tick counters; defaults keep comparisons
  // from degenerating (undefined <= 0 is false and would phantom-jump).
  state.x = finiteOr(state.x, 0);
  state.y = finiteOr(state.y, 0);
  state.vx = finiteOr(state.vx, 0);
  state.vy = finiteOr(state.vy, 0);
  state.grounded = Boolean(state.grounded);
  state.facing = state.facing === -1 ? -1 : 1;
  state.coyoteTicks = Math.max(0, Math.floor(finiteOr(state.coyoteTicks, 0)));
  state.jumpBufferTicks = Math.max(0, Math.floor(finiteOr(state.jumpBufferTicks, 0)));
  state.swapCooldownTicks = Math.max(0, Math.floor(finiteOr(state.swapCooldownTicks, 0)));
  const wasGrounded = state.grounded;
  const preTickVx = state.vx;
  const preTickVy = state.vy;

  let swapped = false;
  if (swapAccepted !== undefined) {
    swapped = swapAccepted;
  } else {
    if (state.swapCooldownTicks > 0) state.swapCooldownTicks -= 1;
    if (frame.swapPressed && state.swapCooldownTicks === 0) {
      swapped = true;
      state.swapCooldownTicks = SWAP_COOLDOWN_TICKS;
    }
  }

  if (state.grounded) state.coyoteTicks = COYOTE_TICKS;
  if (frame.jumpPressed) state.jumpBufferTicks = JUMP_BUFFER_TICKS;

  const tryJump = (): boolean => {
    if (state.jumpBufferTicks <= 0) return false;
    if (!state.grounded && state.coyoteTicks <= 0) return false;
    state.vy = JUMP_VELOCITY;
    state.grounded = false;
    state.coyoteTicks = 0;
    state.jumpBufferTicks = 0;
    return true;
  };

  let jumped = tryJump();

  // An accepted swap freezes velocity for this tick: position integrates with
  // the preserved velocity, so the reported velocity and the travelled path
  // agree (a jump on the same tick still wins and integrates normally).
  const freezeVelocity = swapped && !jumped;
  let deltaX = 0;
  let deltaY = 0;
  if (freezeVelocity) {
    deltaX = state.vx * dt;
    deltaY = state.vy * dt;
  } else {
    const targetSpeed = frame.move * RUN_SPEED;
    const acceleration =
      (state.grounded ? GROUND_ACCELERATION : AIR_ACCELERATION) * dt;
    state.vx = approach(state.vx, targetSpeed, acceleration);
    const gravity =
      state.vy > 0 ? JUMP_RISE_GRAVITY : JUMP_FALL_GRAVITY;
    let nextVy = state.vy - gravity * dt;
    if (nextVy < -MAX_FALL_SPEED) nextVy = -MAX_FALL_SPEED;
    // Trapezoidal integration makes the held-jump apex exactly v0^2 / 2g.
    deltaY = (state.vy + nextVy) * 0.5 * dt;
    state.vy = nextVy;
    deltaX = state.vx * dt;
  }
  if (frame.move !== 0) state.facing = frame.move;

  const collision = world.movePlayer(state, deltaX, deltaY, mode);
  if (collision.hitX) state.vx = 0;
  if (collision.hitY) {
    state.vy = 0;
    state.grounded = collision.grounded;
  } else if (deltaY === 0) {
    // A frozen swap tick can have no vertical travel; the ground probe keeps
    // a standing player grounded instead of flickering airborne for a tick.
    state.grounded = world.isGrounded(state, mode);
  } else {
    state.grounded = false;
  }
  const landed = !wasGrounded && collision.grounded;

  // Landing on a buffered press jumps on the touch tick, not one tick later.
  if (!jumped && state.grounded && state.jumpBufferTicks > 0) {
    jumped = tryJump();
  }

  // The press tick itself is not cut: the button went down during that tick,
  // so a release only shortens the jump from the following tick onward.
  if (!frame.jumpHeld && !frame.jumpPressed && state.vy > 0) {
    state.vy = Math.min(state.vy, JUMP_CUT_SPEED);
  }

  // An accepted swap preserves velocity exactly; a jump on the same tick wins.
  if (swapped && !jumped) {
    state.vx = preTickVx;
    state.vy = preTickVy;
  }

  // The leaving tick starts a full coyote window; a jump-only departure does
  // not, otherwise the jump's cleared coyote would re-arm as a double jump.
  if (state.grounded) state.coyoteTicks = COYOTE_TICKS;
  else if (wasGrounded && !jumped) state.coyoteTicks = COYOTE_TICKS;
  else if (state.coyoteTicks > 0) state.coyoteTicks -= 1;
  // A press keeps its whole buffer for the following JUMP_BUFFER_TICKS ticks.
  if (state.jumpBufferTicks > 0 && !frame.jumpPressed) {
    state.jumpBufferTicks -= 1;
  }

  return {
    jumped,
    landed,
    swapped,
    grounded: state.grounded,
    hitX: collision.hitX,
    hitY: collision.hitY,
    ceiling: collision.ceiling,
  };
}

/**
 * Stateful convenience wrapper for tests and isolated physics probes. `Sim`
 * remains the authority for the shared Day/Night mode; this class tracks its
 * own mode so standalone swap ticks emit the same events.
 */
export class Player {
  readonly state: PlayerState;
  mode: GameMode = 'day';
  private readonly defaultWorld?: World;

  constructor(
    state: Partial<PlayerState> | PlayerState = {},
    worldOrOptions?: WorldArg,
  ) {
    this.state = createInitialPlayerState(state);
    if (typeof worldOrOptions === 'string') {
      this.mode = worldOrOptions;
    } else if (worldOrOptions && typeof worldOrOptions === 'object') {
      this.defaultWorld =
        toWorld((worldOrOptions as PlayerStepOptions).world) ??
        toWorld(worldOrOptions);
      const mode = (worldOrOptions as PlayerStepOptions).mode;
      if (mode) this.mode = mode;
    }
  }

  // Field delegates so probes can read/write the wrapped state directly.
  get x(): number { return this.state.x; }
  set x(value: number) { this.state.x = value; }
  get y(): number { return this.state.y; }
  set y(value: number) { this.state.y = value; }
  get vx(): number { return this.state.vx; }
  set vx(value: number) { this.state.vx = value; }
  get vy(): number { return this.state.vy; }
  set vy(value: number) { this.state.vy = value; }
  get grounded(): boolean { return this.state.grounded; }
  set grounded(value: boolean) { this.state.grounded = value; }
  get facing(): -1 | 1 { return this.state.facing; }
  set facing(value: -1 | 1) { this.state.facing = value; }

  tick(
    input: InputFrame | Partial<InputFrame> = {},
    worldOrOptions?: WorldArg,
    modeOrDt?: GameMode | number | PlayerStepOptions,
    maybeDt?: number,
  ): SimEvent[] {
    const frame = normalizeInput(input);
    const resolved = resolveStepWorld(
      worldOrOptions ?? this.defaultWorld,
      modeOrDt,
      maybeDt,
      this.mode,
    );
    this.mode = resolved.mode;

    // Mirror Sim: accept the swap before collision so this tick already uses
    // the new layer's solids, and pass the decision so stepPlayer does not
    // deduct the cooldown twice.
    const decision = acceptSwap(this.state, this.mode, frame);
    this.mode = decision.mode;

    const result = stepPlayer(this.state, frame, resolved.world, {
      mode: this.mode,
      swapAccepted: decision.swapped,
      dt: resolved.dt,
    });
    const events: SimEvent[] = [];
    if (result.swapped) {
      events.push(this.mode === 'night' ? 'SwappedNight' : 'SwappedDay');
    }
    if (result.jumped) events.push('Jumped');
    if (result.landed) events.push('Landed');
    return events;
  }

  step(
    input: InputFrame | Partial<InputFrame> = {},
    worldOrOptions?: WorldArg,
    modeOrDt?: GameMode | number | PlayerStepOptions,
    maybeDt?: number,
  ): SimEvent[] {
    return this.tick(input, worldOrOptions, modeOrDt, maybeDt);
  }
}

export const tickPlayer = stepPlayer;
export const updatePlayer = stepPlayer;

export default Player;
