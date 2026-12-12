import type { GameMode, PlayerState, SimState } from '../sim/types.ts';
import type { GhostData, SaveStore } from '../storage/SaveStore.ts';

/** Ghost positions are stored in hundredths of a tile. */
export const GHOST_COORD_SCALE = 100;
export const GHOST_COORD_STEP = 1 / GHOST_COORD_SCALE;
/** Two numbers (x, y) per recorded fixed tick. */
export const GHOST_FRAME_STRIDE = 2;
/** The simulation and the PB ghost share this fixed tick rate. */
export const GHOST_TICK_RATE = 60;

export const GHOST_MODE_DAY = 0;
export const GHOST_MODE_NIGHT = 1;

export type GhostModeValue = typeof GHOST_MODE_DAY | typeof GHOST_MODE_NIGHT;
export type GhostModeInput =
  | GameMode
  | GhostModeValue
  | boolean
  | 0
  | 1
  | '0'
  | '1'
  | null
  | undefined;

/** Quantise one tile-space coordinate to the save schema's 1/100 resolution. */
export function quantizeGhostCoord(value: unknown): number {
  const numeric =
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const quantised =
    Math.round(numeric * GHOST_COORD_SCALE) / GHOST_COORD_SCALE;
  // JSON turns -0 into 0; normalise now so an in-memory ghost deep-equals a
  // reloaded one.
  return Object.is(quantised, -0) ? 0 : quantised;
}

export const quantiseGhostCoord = quantizeGhostCoord;
export const quantizeCoord = quantizeGhostCoord;
export const quantizeGhost = quantizeGhostCoord;

export function ghostModeValue(mode: GhostModeInput): GhostModeValue {
  if (mode === 'night' || mode === 1 || mode === '1' || mode === true) {
    return GHOST_MODE_NIGHT;
  }
  return GHOST_MODE_DAY;
}

export function ghostModeFromValue(value: unknown): GameMode {
  return ghostModeValue(value as GhostModeInput) === GHOST_MODE_NIGHT
    ? 'night'
    : 'day';
}

export interface GhostSample {
  x: number;
  y: number;
  mode?: GhostModeInput;
}

export interface GhostRecorderOptions {
  levelId?: string;
  /** Also accepts a LevelDef-shaped object. */
  level?: string | { id: string };
  assist?: boolean;
}

/** A recorded PB is only allowed to replace an existing one when it is faster. */
export function shouldReplaceGhost(
  existing: Pick<GhostData, 'timeMs'> | null | undefined,
  timeMs: number,
): boolean {
  return !existing || timeMs < existing.timeMs;
}

/** Write a finished ghost to its level slot, preserving a faster stored PB. */
export function saveGhostIfFaster(
  store: SaveStore,
  levelId: string,
  ghost: Omit<GhostData, 'levelId'> & Partial<Pick<GhostData, 'levelId'>>,
): boolean {
  if (!shouldReplaceGhost(store.loadGhost(levelId), ghost.timeMs)) {
    return false;
  }
  const { levelId: _levelId, ...rest } = ghost;
  void _levelId;
  return store.saveGhost(levelId, rest);
}

function isPlayerState(value: unknown): value is PlayerState {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as PlayerState).x === 'number' &&
    typeof (value as PlayerState).y === 'number'
  );
}

function isSimState(value: unknown): value is SimState {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as SimState).persistent === 'object' &&
    (value as SimState).persistent !== null &&
    isPlayerState((value as SimState).persistent.player)
  );
}

/**
 * Captures one quantised (x, y, mode) sample per fixed simulation tick.
 * The recorder has no clock of its own: callers feed it the post-tick state,
 * so pausing the sim automatically pauses the recording.
 */
export class GhostRecorder {
  readonly levelId: string;
  private assistValue: boolean;
  /** Flat [x, y, x, y, ...] in tile units, quantised to 0.01. */
  readonly frames: number[] = [];
  /** One packed mode per tick: 0 = day, 1 = night. */
  readonly modes: number[] = [];

  private lastMode: GhostModeValue = GHOST_MODE_DAY;

  constructor(
    levelOrOptions: string | GhostRecorderOptions | { id: string } = {},
    maybeOptions: GhostRecorderOptions | boolean = {},
  ) {
    const optionBag: GhostRecorderOptions =
      typeof maybeOptions === 'boolean'
        ? { assist: maybeOptions }
        : maybeOptions;
    const options: GhostRecorderOptions & { id?: string } =
      typeof levelOrOptions === 'string'
        ? { ...optionBag, levelId: levelOrOptions }
        : { ...levelOrOptions };
    this.levelId = String(
      options.levelId ??
        options.id ??
        (typeof options.level === 'string' ? options.level : options.level?.id) ??
        'level',
    );
    this.assistValue = options.assist === true;
  }

  get assist(): boolean {
    return this.assistValue;
  }

  /**
   * Latch the Assist flag: once any part of a recording ran assisted, the
   * saved ghost must say so even if Assist is switched back off mid-run.
   */
  setAssist(enabled: boolean): boolean {
    this.assistValue = this.assistValue || Boolean(enabled);
    return this.assistValue;
  }

  /** Number of recorded ticks (frames array length / 2). */
  get tickCount(): number {
    return Math.floor(this.frames.length / GHOST_FRAME_STRIDE);
  }

  get ticks(): number {
    return this.tickCount;
  }

  get frameCount(): number {
    return this.tickCount;
  }

  get length(): number {
    return this.tickCount;
  }

  get index(): number {
    return this.tickCount;
  }

  get durationTicks(): number {
    return this.tickCount;
  }

  /** Duration derived from the fixed tick clock, used when no PB time is given. */
  get timeMs(): number {
    return Math.round((this.tickCount / GHOST_TICK_RATE) * 1000);
  }

  /** Capture one tick from x/y plus an optional mode. */
  record(
    xOrSample: number | GhostSample | PlayerState | SimState,
    y?: number,
    mode?: GhostModeInput,
  ): this {
    // Accept a Sim wrapper (`{ state }`) as well as the state itself.
    if (
      typeof xOrSample === 'object' &&
      xOrSample !== null &&
      !isSimState(xOrSample) &&
      isSimState((xOrSample as unknown as { state?: unknown }).state)
    ) {
      return this.record((xOrSample as unknown as { state: SimState }).state);
    }
    let x = xOrSample;
    let yValue = y ?? 0;
    let modeValue = mode;
    if (isSimState(xOrSample)) {
      x = xOrSample.persistent.player.x;
      yValue = xOrSample.persistent.player.y;
      modeValue = xOrSample.mode;
    } else if (typeof xOrSample === 'object' && xOrSample !== null) {
      const sample = xOrSample as GhostSample;
      x = sample.x;
      yValue = sample.y;
      if (sample.mode !== undefined) modeValue = sample.mode;
    }
    const packedMode =
      modeValue === undefined ? this.lastMode : ghostModeValue(modeValue);
    this.lastMode = packedMode;
    this.frames.push(
      quantizeGhostCoord(x),
      quantizeGhostCoord(yValue),
    );
    this.modes.push(packedMode);
    return this;
  }

  capture(
    xOrSample: number | GhostSample | PlayerState | SimState,
    y?: number,
    mode?: GhostModeInput,
  ): this {
    return this.record(xOrSample, y, mode);
  }

  addFrame(
    xOrSample: number | GhostSample | PlayerState | SimState,
    y?: number,
    mode?: GhostModeInput,
  ): this {
    return this.record(xOrSample, y, mode);
  }

  push(
    xOrSample: number | GhostSample | PlayerState | SimState,
    y?: number,
    mode?: GhostModeInput,
  ): this {
    return this.record(xOrSample, y, mode);
  }

  sample(
    xOrSample: number | GhostSample | PlayerState | SimState,
    y?: number,
    mode?: GhostModeInput,
  ): this {
    return this.record(xOrSample, y, mode);
  }

  recordTick(
    xOrSample: number | GhostSample | PlayerState | SimState,
    y?: number,
    mode?: GhostModeInput,
  ): this {
    return this.record(xOrSample, y, mode);
  }

  recordState(state: SimState): this {
    return this.record(state);
  }

  captureState(state: SimState): this {
    return this.record(state);
  }

  recordSim(state: SimState | { state: SimState }): this {
    return this.record('state' in state ? state.state : state);
  }

  captureSim(state: SimState | { state: SimState }): this {
    return this.recordSim(state);
  }

  getFrames(): number[] {
    return this.frames.slice();
  }

  getModes(): number[] {
    return this.modes.slice();
  }

  reset(): this {
    this.frames.length = 0;
    this.modes.length = 0;
    this.lastMode = GHOST_MODE_DAY;
    return this;
  }

  clear(): this {
    return this.reset();
  }

  /** Finish the recording as a save-schema ghost record. */
  finish(timeMs: number = this.timeMs): GhostData {
    const time = Number.isFinite(timeMs)
      ? Math.max(0, Math.round(timeMs))
      : this.timeMs;
    const ghost: GhostData = {
      levelId: this.levelId,
      timeMs: time,
      assist: this.assist,
      frames: this.frames.slice(),
    };
    if (this.modes.length > 0) ghost.modes = this.modes.slice();
    return ghost;
  }

  finishGhost(timeMs: number = this.timeMs): GhostData {
    return this.finish(timeMs);
  }

  toGhost(timeMs: number = this.timeMs): GhostData {
    return this.finish(timeMs);
  }

  build(timeMs: number = this.timeMs): GhostData {
    return this.finish(timeMs);
  }

  snapshot(timeMs: number = this.timeMs): GhostData {
    return this.finish(timeMs);
  }

  ghost(timeMs: number = this.timeMs): GhostData {
    return this.finish(timeMs);
  }

  getGhost(timeMs: number = this.timeMs): GhostData {
    return this.finish(timeMs);
  }

  /** Persist only when this run beats the stored PB time. */
  save(store: SaveStore, timeMs: number = this.timeMs): boolean {
    return saveGhostIfFaster(store, this.levelId, this.finish(timeMs));
  }

  saveIfFaster(store: SaveStore, timeMs: number = this.timeMs): boolean {
    return this.save(store, timeMs);
  }

  saveGhost(store: SaveStore, timeMs: number = this.timeMs): boolean {
    return this.save(store, timeMs);
  }

  write(store: SaveStore, timeMs: number = this.timeMs): boolean {
    return this.save(store, timeMs);
  }

  persist(store: SaveStore, timeMs: number = this.timeMs): boolean {
    return this.save(store, timeMs);
  }

  commit(store: SaveStore, timeMs: number = this.timeMs): boolean {
    return this.save(store, timeMs);
  }
}

export const createGhostRecorder = (
  levelOrOptions?: string | GhostRecorderOptions,
  options?: GhostRecorderOptions,
): GhostRecorder => new GhostRecorder(levelOrOptions, options);

export default GhostRecorder;
