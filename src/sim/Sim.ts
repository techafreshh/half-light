import { enterGoal } from '../entities/Goal.ts';
import type { InputFrame } from '../input/InputFrame.ts';
import type { LevelDef, SolidDef, Vec2 } from '../levels/types.ts';
import type { SimEvent } from './events.ts';
import { acceptSwap, normalizeInput, stepPlayer } from './Player.ts';
import {
  ASSIST_REWIND_CAPACITY,
  REWIND_CAPACITY,
  RewindBuffer,
} from './RewindBuffer.ts';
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

type TickInput = InputFrame | Partial<InputFrame>;

const PLAYER_FIELDS = [
  'x',
  'y',
  'vx',
  'vy',
  'grounded',
  'facing',
  'coyoteTicks',
  'jumpBufferTicks',
  'swapCooldownTicks',
] as const;

/** Player fields passed flat on the options object, not nested under `player`. */
function pickPlayerFields(options: SimOptions): Partial<PlayerState> {
  const picked: Partial<PlayerState> = {};
  const record = options as unknown as Record<string, unknown>;
  for (const field of PLAYER_FIELDS) {
    if (field in record) {
      (picked as Record<string, unknown>)[field] = record[field];
    }
  }
  return picked;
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
): { level: SimLevelInput; options: SimOptions } {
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
  /** History the Night layer reads back through; Day records into it. */
  readonly rewindBuffer: RewindBuffer;
  world: World;
  state: SimState;

  private readonly playerOverrides: Partial<PlayerState>;

  constructor(
    levelOrOptions?: SimLevelInput | SimOptions,
    options: SimOptions = {},
  ) {
    const resolved = resolveConstructorArgs(levelOrOptions, options);
    this.assist = Boolean(resolved.options.assist);
    // Built before the first state so buildState can seed tick 0.
    this.rewindBuffer = new RewindBuffer(
      this.assist ? ASSIST_REWIND_CAPACITY : REWIND_CAPACITY,
    );
    this.playerOverrides = {
      ...pickPlayerFields(resolved.options),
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
    this.rewindBuffer.clear();
    this.rewindBuffer.record(state.world, 0);
    return state;
  }

  /** Alias for call sites that speak of "the buffer" rather than the field. */
  get buffer(): RewindBuffer {
    return this.rewindBuffer;
  }

  get player(): PlayerState {
    return this.state.persistent.player;
  }

  get playerState(): PlayerState {
    return this.state.persistent.player;
  }

  get persistent() {
    return this.state.persistent;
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

  getPlayerState(): PlayerState {
    return this.state.persistent.player;
  }

  setPlayerState(overrides: Partial<PlayerState>): PlayerState {
    return this.setPlayer(overrides);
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

  /**
   * Advance exactly one 60 Hz tick and return the events it emitted.
   * Accepts `tick(frame)`, `tick(frame, dt)` or `tick(dt, frame)`; the Loop
   * vocabulary passes the fixed step first, the sim vocabulary the frame.
   */
  tick(
    inputOrDt?: TickInput | number,
    maybeInputOrDt?: TickInput | number,
  ): SimEvent[] {
    let input: TickInput | undefined;
    let dt: number | undefined;
    if (typeof inputOrDt === 'number') {
      dt = inputOrDt;
      if (maybeInputOrDt && typeof maybeInputOrDt === 'object') {
        input = maybeInputOrDt;
      }
    } else {
      input = inputOrDt;
      if (typeof maybeInputOrDt === 'number') dt = maybeInputOrDt;
    }
    const frame = normalizeInput(input);
    const player = this.state.persistent.player;
    const events: SimEvent[] = [];
    const wasGrounded = player.grounded;

    const decision = acceptSwap(player, this.state.mode, frame);
    this.state.mode = decision.mode;
    const swapped = decision.swapped;
    if (swapped) {
      events.push(decision.mode === 'night' ? 'SwappedNight' : 'SwappedDay');
    }

    // Night restores the world from the ring while the player keeps moving
    // forward; the player and persistent progress are never rewound.
    if (this.state.mode === 'night' && this.rewindBuffer.size > 0) {
      this.state.world = this.rewindBuffer.stepBack();
    }

    // stepPlayer restores the pre-tick velocity on an accepted swap (unless a
    // jump fires), so the swap tick is exactly velocity-neutral.
    const result = stepPlayer(player, frame, this.world, {
      mode: this.state.mode,
      swapAccepted: swapped,
      dt,
    });

    if (result.jumped) events.push('Jumped');
    if (result.landed && !wasGrounded) events.push('Landed');

    this.state.tick += 1;
    this.state.persistent.timerTicks += 1;

    if (enterGoal(this.state, this.world.level)) {
      events.push('DoorOpened', 'GoalReached');
    }

    if (this.state.mode === 'day') {
      // The buffer's own clock is the write head, not the sim tick: after a
      // Night excursion, Day resumes from the read cursor and truncates the
      // abandoned future instead of jumping the ring forward.
      this.rewindBuffer.record(
        this.state.world,
        this.rewindBuffer.cursorTick + 1,
      );
    }
    return events;
  }

  step(input?: TickInput | number, maybe?: TickInput | number): SimEvent[] {
    return this.tick(input, maybe);
  }

  advance(input?: TickInput | number, maybe?: TickInput | number): SimEvent[] {
    return this.tick(input, maybe);
  }

  update(input?: TickInput | number, maybe?: TickInput | number): SimEvent[] {
    return this.tick(input, maybe);
  }
}

export function createSim(
  levelOrOptions?: SimLevelInput | SimOptions,
  options: SimOptions = {},
): Sim {
  return new Sim(levelOrOptions, options);
}

export default Sim;
