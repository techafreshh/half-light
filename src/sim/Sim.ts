import type { InputFrame } from '../input/InputFrame.ts';
import type { LevelDef, SolidDef, Vec2 } from '../levels/types.ts';
import type { SimEvent } from './events.ts';
import {
  SWAP_COOLDOWN_TICKS,
  normalizeInput,
  stepPlayer,
} from './Player.ts';
import { World, type LevelInput } from './World.ts';
import type { GameMode, PlayerState, SimState } from './types.ts';
import {
  createInitialPersistentState,
  createInitialPlayerState,
  createInitialSimState,
} from './types.ts';

export type SimLevelInput = LevelInput;

export interface SimOptions {
  assist?: boolean;
  level?: SimLevelInput;
  player?: Partial<PlayerState>;
  spawn?: Vec2;
  /** Assist keeps the same 60 Hz tick rate; the shell scales wall time. */
  tickSeconds?: number;
}

function looksLikeLevel(value: unknown): value is Partial<LevelDef> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    'solids' in record ||
    'spawn' in record ||
    'goal' in record ||
    'id' in record ||
    'name' in record
  );
}

function resolveConstructorArgs(
  levelOrOptions?: SimLevelInput | SimOptions,
  options: SimOptions = {},
): { level: SimLevelInput; options: SimOptions; playerOverrides?: Partial<PlayerState> } {
  if (levelOrOptions instanceof World) {
    return { level: levelOrOptions, options };
  }
  if (Array.isArray(levelOrOptions)) {
    return { level: levelOrOptions as readonly SolidDef[], options };
  }
  if (looksLikeLevel(levelOrOptions)) {
    const merged = {
      ...(levelOrOptions as SimOptions),
      ...options,
    };
    return { level: merged.level ?? levelOrOptions, options: merged };
  }
  const merged = {
    ...((levelOrOptions ?? {}) as SimOptions),
    ...options,
  };
  return { level: merged.level, options: merged };
}

/**
 * Headless deterministic simulation. A tick takes one sampled InputFrame and
 * advances exactly 1/60 s; no DOM, wall clock or ambient randomness is consulted.
 */
export class Sim {
  readonly assist: boolean;
  world: World;
  state: SimState;

  private readonly playerOverrides: Partial<PlayerState>;

  constructor(
    levelOrOptions?: SimLevelInput | SimOptions,
    options: SimOptions = {},
  ) {
    const resolved = resolveConstructorArgs(levelOrOptions, options);
    this.assist = Boolean(resolved.options.assist);
    this.playerOverrides = {
      ...(resolved.options.player ?? {}),
      ...(resolved.options.spawn
        ? { x: resolved.options.spawn.x, y: resolved.options.spawn.y }
        : {}),
    };
    this.world = new World(resolved.level ?? resolved.options.level);
    this.state = this.buildState();
  }

  private buildState(): SimState {
    const spawn = this.world.level.spawn;
    const player = createInitialPlayerState({
      x: spawn.x,
      y: spawn.y,
      ...this.playerOverrides,
    });
    const state = createInitialSimState({
      persistent: createInitialPersistentState({ player }),
    });
    this.world.settlePlayer(state.persistent.player, state.mode);
    return state;
  }

  get player(): PlayerState {
    return this.state.persistent.player;
  }

  get mode(): GameMode {
    return this.state.mode;
  }

  get tickCount(): number {
    return this.state.tick;
  }

  getPlayer(): PlayerState {
    return this.state.persistent.player;
  }

  setPlayer(overrides: Partial<PlayerState>): PlayerState {
    Object.assign(this.state.persistent.player, overrides);
    return this.state.persistent.player;
  }

  getState(): SimState {
    return this.state;
  }

  setMode(mode: GameMode): void {
    this.state.mode = mode;
  }

  setLevel(level?: SimLevelInput): void {
    this.world = new World(level);
    this.state = this.buildState();
  }

  reset(): void {
    this.state = this.buildState();
  }

  /** Advance exactly one 60 Hz tick and return the events it emitted. */
  tick(input?: InputFrame | Partial<InputFrame>): SimEvent[] {
    const frame = normalizeInput(input);
    const player = this.state.persistent.player;
    const events: SimEvent[] = [];
    const wasGrounded = player.grounded;
    const preSwapVx = player.vx;
    const preSwapVy = player.vy;

    if (player.swapCooldownTicks > 0) player.swapCooldownTicks -= 1;

    let swapped = false;
    if (frame.swapPressed && player.swapCooldownTicks === 0) {
      const nextMode: GameMode =
        this.state.mode === 'day' ? 'night' : 'day';
      this.state.mode = nextMode;
      player.swapCooldownTicks = SWAP_COOLDOWN_TICKS;
      swapped = true;
      events.push(nextMode === 'night' ? 'SwappedNight' : 'SwappedDay');
    }

    const result = stepPlayer(
      player,
      frame,
      this.world,
      this.state.mode,
    );

    if (swapped) {
      // The swap itself must not alter velocity. Keeping the pre-tick vertical
      // speed makes the swap tick exactly velocity-neutral, as the contract
      // requires; a jump on the same tick still wins.
      player.vx = preSwapVx;
      if (!result.jumped) player.vy = preSwapVy;
    }

    if (result.jumped) events.push('Jumped');
    if (result.landed && !wasGrounded) events.push('Landed');

    this.state.tick += 1;
    this.state.persistent.timerTicks += 1;
    return events;
  }

  step(input?: InputFrame | Partial<InputFrame>): SimEvent[] {
    return this.tick(input);
  }

  advance(input?: InputFrame | Partial<InputFrame>): SimEvent[] {
    return this.tick(input);
  }

  update(input?: InputFrame | Partial<InputFrame>): SimEvent[] {
    return this.tick(input);
  }
}

export function createSim(
  levelOrOptions?: SimLevelInput | SimOptions,
  options: SimOptions = {},
): Sim {
  return new Sim(levelOrOptions, options);
}

export default Sim;
