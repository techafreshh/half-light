import type { InputFrame, MoveAxis } from '../input/InputFrame.ts';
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
/** Fast enough to reach top speed inside a couple of ticks, never floaty. */
export const GROUND_ACCELERATION = 120;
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
  grounded: boolean;
  hitX: boolean;
  hitY: boolean;
  ceiling: boolean;
}

export interface PlayerStepOptions {
  world?: World;
  mode?: GameMode;
  dt?: number;
}

const FALLBACK_WORLD = new World();

/** Missing held-state on a press defaults to held so a bare press is a hop. */
export function normalizeInput(
  input: InputFrame | Partial<InputFrame> = {},
): InputFrame {
  const move: MoveAxis =
    input.move === 1 || input.move === -1 ? input.move : 0;
  const jumpPressed = Boolean(input.jumpPressed);
  return {
    move,
    jumpPressed,
    jumpHeld:
      input.jumpHeld === undefined ? jumpPressed : Boolean(input.jumpHeld),
    swapPressed: Boolean(input.swapPressed),
  };
}

export function createPlayerState(
  overrides: Partial<PlayerState> = {},
): PlayerState {
  return createInitialPlayerState(overrides);
}

function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(current + maxDelta, target);
  if (current > target) return Math.max(current - maxDelta, target);
  return target;
}

function resolveStepWorld(
  worldOrOptions?: World | PlayerStepOptions | GameMode | number,
  modeOrDt?: GameMode | number,
  maybeDt?: number,
): { world: World; mode: GameMode; dt: number } {
  let world: World | undefined;
  let mode: GameMode = 'day';
  let dt = SIM_TICK_SECONDS;

  if (worldOrOptions instanceof World) {
    world = worldOrOptions;
    if (typeof modeOrDt === 'string') mode = modeOrDt;
    else if (typeof modeOrDt === 'number') dt = modeOrDt;
    if (typeof maybeDt === 'number') dt = maybeDt;
  } else if (typeof worldOrOptions === 'string') {
    mode = worldOrOptions;
    if (typeof modeOrDt === 'number') dt = modeOrDt;
  } else if (typeof worldOrOptions === 'number') {
    dt = worldOrOptions;
    if (typeof modeOrDt === 'string') mode = modeOrDt;
  } else if (worldOrOptions && typeof worldOrOptions === 'object') {
    world = worldOrOptions.world;
    mode = worldOrOptions.mode ?? 'day';
    dt = worldOrOptions.dt ?? SIM_TICK_SECONDS;
  }

  return {
    world: world ?? FALLBACK_WORLD,
    mode,
    dt: Number.isFinite(dt) && dt > 0 ? dt : SIM_TICK_SECONDS,
  };
}

/**
 * Advance the player exactly one fixed tick. Horizontal and vertical velocity
 * are integrated separately; `World` resolves the AABB one axis at a time.
 */
export function stepPlayer(
  state: PlayerState,
  input: InputFrame | Partial<InputFrame> = {},
  worldOrOptions?: World | PlayerStepOptions | GameMode | number,
  modeOrDt?: GameMode | number,
  maybeDt?: number,
): PlayerTickResult {
  const frame = normalizeInput(input);
  const { world, mode, dt } = resolveStepWorld(
    worldOrOptions,
    modeOrDt,
    maybeDt,
  );
  const wasGrounded = state.grounded;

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

  const targetSpeed = frame.move * RUN_SPEED;
  const acceleration =
    (state.grounded ? GROUND_ACCELERATION : AIR_ACCELERATION) * dt;
  state.vx = approach(state.vx, targetSpeed, acceleration);
  if (frame.move !== 0) state.facing = frame.move;

  const gravity =
    state.vy > 0 ? JUMP_RISE_GRAVITY : JUMP_FALL_GRAVITY;
  let nextVy = state.vy - gravity * dt;
  if (nextVy < -MAX_FALL_SPEED) nextVy = -MAX_FALL_SPEED;
  // Trapezoidal integration makes the held-jump apex exactly v0^2 / 2g.
  const deltaY = (state.vy + nextVy) * 0.5 * dt;
  state.vy = nextVy;
  const deltaX = state.vx * dt;

  const collision = world.movePlayer(state, deltaX, deltaY, mode);
  if (collision.hitX) state.vx = 0;
  if (collision.hitY) {
    state.vy = 0;
    state.grounded = collision.grounded;
  } else {
    state.grounded = false;
  }
  const landed = !wasGrounded && collision.grounded;

  // Landing on a buffered press jumps on the touch tick, not one tick later.
  if (!jumped && state.grounded && state.jumpBufferTicks > 0) {
    jumped = tryJump();
  }

  if (!frame.jumpHeld && state.vy > 0) {
    state.vy = Math.min(state.vy, JUMP_CUT_SPEED);
  }

  if (state.grounded) state.coyoteTicks = COYOTE_TICKS;
  else if (state.coyoteTicks > 0) state.coyoteTicks -= 1;
  if (state.jumpBufferTicks > 0) state.jumpBufferTicks -= 1;

  return {
    jumped,
    landed,
    grounded: state.grounded,
    hitX: collision.hitX,
    hitY: collision.hitY,
    ceiling: collision.ceiling,
  };
}

/**
 * Stateful convenience wrapper for tests and isolated physics probes. `Sim`
 * owns mode and swap cooldown; this class is just the player slice.
 */
export class Player {
  readonly state: PlayerState;

  constructor(state: Partial<PlayerState> | PlayerState = {}) {
    this.state =
      'x' in state && 'y' in state
        ? (state as PlayerState)
        : createInitialPlayerState(state);
  }

  tick(
    input: InputFrame | Partial<InputFrame> = {},
    worldOrOptions?: World | PlayerStepOptions | GameMode | number,
    modeOrDt?: GameMode | number,
    maybeDt?: number,
  ): SimEvent[] {
    const result = stepPlayer(
      this.state,
      input,
      worldOrOptions,
      modeOrDt,
      maybeDt,
    );
    const events: SimEvent[] = [];
    if (result.jumped) events.push('Jumped');
    if (result.landed) events.push('Landed');
    return events;
  }

  step(
    input: InputFrame | Partial<InputFrame> = {},
    worldOrOptions?: World | PlayerStepOptions | GameMode | number,
    modeOrDt?: GameMode | number,
    maybeDt?: number,
  ): SimEvent[] {
    return this.tick(input, worldOrOptions, modeOrDt, maybeDt);
  }
}

export const tickPlayer = stepPlayer;
export const updatePlayer = stepPlayer;

export default Player;
