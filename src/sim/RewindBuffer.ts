import type { RewindableState } from './types';

/** Six seconds of history at the fixed 60 Hz simulation rate. */
export const REWIND_CAPACITY = 360;
/** Ten seconds of history while Assist mode is enabled. */
export const ASSIST_REWIND_CAPACITY = 600;

export const REWIND_CAPACITY_TICKS = REWIND_CAPACITY;
export const ASSIST_REWIND_CAPACITY_TICKS = ASSIST_REWIND_CAPACITY;

export interface RewindBufferOptions {
  capacity?: number;
  capacityTicks?: number;
  /** Deepen the ring to the Assist capacity when no explicit capacity wins. */
  assist?: boolean;
}

type RewindBufferCapacityArg = number | RewindBufferOptions;

function resolveCapacity(arg: RewindBufferCapacityArg): number {
  if (typeof arg === 'number') return arg;
  if (arg !== null && typeof arg === 'object') {
    return (
      arg.capacity ??
      arg.capacityTicks ??
      (arg.assist ? ASSIST_REWIND_CAPACITY : REWIND_CAPACITY)
    );
  }
  return Number.NaN;
}

interface RewindFrame {
  tick: number;
  world: RewindableState;
}

function clonePlainValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clonePlainValue);
  if (typeof value === 'object' && value !== null) {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype === Object.prototype || prototype === null) {
      const copy: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value)) {
        copy[key] = clonePlainValue(entry);
      }
      return copy;
    }
  }
  return value;
}

function cloneEntityList<T>(value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => clonePlainValue(entry) as T);
}

/**
 * The slice a frame may hold. A SimState-shaped value is unwrapped to its
 * `world`, so player/persistent fields can never enter the ring by accident;
 * missing entity lists read as empty instead of failing the snapshot.
 */
function rewindableSource(state: unknown): Record<string, unknown> {
  if (typeof state !== 'object' || state === null) return {};
  const record = state as Record<string, unknown>;
  if (!Array.isArray(record.movers)) {
    const world = record.world;
    if (typeof world === 'object' && world !== null && !Array.isArray(world)) {
      return world as Record<string, unknown>;
    }
  }
  return record;
}

/**
 * Deep-copy every entity so a recorded frame cannot alias the live world,
 * including any nested plain-data fields beyond the flat contract fields.
 */
export function cloneRewindableState(state: RewindableState): RewindableState {
  const source = rewindableSource(state);
  return {
    movers: cloneEntityList(source.movers),
    crumbles: cloneEntityList(source.crumbles),
    enemies: cloneEntityList(source.enemies),
    projectiles: cloneEntityList(source.projectiles),
  };
}

/**
 * Ring of rewindable-world snapshots. Day records at the write head, Night
 * reads backward through the same frames, and resuming Day truncates every
 * frame after the read cursor so the new forward branch replaces the old one.
 *
 * The player and all permanent progress live outside `RewindableState`, so
 * this buffer cannot rewind them even by accident.
 */
export class RewindBuffer {
  private capacityValue: number;

  private frames: Array<RewindFrame | undefined>;
  private headTickValue = 0;
  private oldestTickValue = 0;
  private cursorTickValue: number | null = null;
  private hasFrame = false;

  constructor(capacityTicks: RewindBufferCapacityArg = REWIND_CAPACITY) {
    const capacity = resolveCapacity(capacityTicks);
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('RewindBuffer capacity must be a positive integer');
    }
    this.capacityValue = capacity;
    this.frames = new Array<RewindFrame | undefined>(capacity);
  }

  get capacity(): number {
    return this.capacityValue;
  }

  set capacity(capacityTicks: number) {
    this.setCapacity(capacityTicks);
  }

  /** Assist-depth ring (600 ticks) without repeating the capacity literal. */
  static assist(): RewindBuffer {
    return new RewindBuffer(ASSIST_REWIND_CAPACITY);
  }

  /** Tick of the newest recorded frame, or -1 while empty. */
  get headTick(): number {
    return this.hasFrame ? this.headTickValue : -1;
  }

  get newestTick(): number {
    return this.headTick;
  }

  /** Oldest frame still held by the ring, or -1 while empty. */
  get oldestTick(): number {
    return this.hasFrame ? this.oldestTickValue : -1;
  }

  /** Night read position; defaults to the write head before Night starts. */
  get cursorTick(): number {
    if (!this.hasFrame) return -1;
    return this.cursorTickValue ?? this.headTickValue;
  }

  get size(): number {
    return this.hasFrame ? this.headTickValue - this.oldestTickValue + 1 : 0;
  }

  /** Alias for `size` in the collection vocabulary a ring buffer invites. */
  get length(): number {
    return this.size;
  }

  get head(): number {
    return this.headTick;
  }

  get oldest(): number {
    return this.oldestTick;
  }

  get cursor(): number {
    return this.cursorTick;
  }

  get isFull(): boolean {
    return this.size === this.capacity;
  }

  /** Constructor-vocabulary alias; `capacity` stays the canonical field. */
  get capacityTicks(): number {
    return this.capacityValue;
  }

  /**
   * Resize the ring without restarting the run. Growing keeps every retained
   * frame; shrinking keeps the newest frames and clamps the Night cursor into
   * the surviving window. This is how a mid-run Assist toggle changes depth.
   */
  setCapacity(capacityTicks: number): this {
    const next = capacityTicks;
    if (!Number.isInteger(next) || next <= 0) {
      throw new RangeError('RewindBuffer capacity must be a positive integer');
    }
    if (next === this.capacityValue) return this;

    const kept: RewindFrame[] = [];
    if (this.hasFrame) {
      const first = Math.max(
        this.oldestTickValue,
        this.headTickValue - next + 1,
      );
      for (let tick = first; tick <= this.headTickValue; tick += 1) {
        const frame = this.frames[this.slot(tick)];
        if (frame !== undefined && frame.tick === tick) kept.push(frame);
      }
    }

    const previousCursor = this.cursorTickValue;
    this.capacityValue = next;
    this.frames = new Array<RewindFrame | undefined>(next);
    for (const frame of kept) {
      this.frames[frame.tick % next] = frame;
    }
    if (this.hasFrame && kept.length > 0) {
      this.oldestTickValue = kept[0].tick;
      if (previousCursor !== null) {
        this.cursorTickValue = Math.max(
          this.oldestTickValue,
          Math.min(previousCursor, this.headTickValue),
        );
      }
    }
    return this;
  }

  /** Aliases used by the shell and probes that speak in ticks or ring sizes. */
  resize(capacityTicks: number): this {
    return this.setCapacity(capacityTicks);
  }

  setCapacityTicks(capacityTicks: number): this {
    return this.setCapacity(capacityTicks);
  }

  /** Vocabulary used by the PRD's Day/Night table. */
  get writeHead(): number {
    return this.headTick;
  }

  get readCursor(): number {
    return this.cursorTick;
  }

  /**
   * Record one Day tick. The tick may be supplied before or after the state;
   * without one the buffer advances its own clock from 1.
   */
  record(state: RewindableState, tick?: number): void;
  record(tick: number, state: RewindableState): void;
  record(
    first: RewindableState | number,
    second?: RewindableState | number,
  ): void {
    let state: RewindableState;
    let tick: number | undefined;
    if (typeof first === 'number') {
      if (typeof second !== 'object' || second === null) {
        throw new TypeError('record(tick, state) needs a state object');
      }
      tick = first;
      state = second;
    } else {
      state = first;
      if (second !== undefined && typeof second !== 'number') {
        throw new TypeError('record(state, tick) needs a numeric tick');
      }
      tick = second;
    }

    const at = tick ?? (this.hasFrame ? this.headTickValue + 1 : 1);
    if (!Number.isInteger(at) || at < 0) {
      throw new RangeError('RewindBuffer ticks must be non-negative integers');
    }
    if (this.hasFrame && at > this.headTickValue + 1) {
      throw new RangeError('RewindBuffer records must advance one tick at a time');
    }

    if (!this.hasFrame) {
      this.headTickValue = at;
      this.oldestTickValue = at;
      this.hasFrame = true;
    } else if (at <= this.headTickValue) {
      // Recording over the past is a new branch: discard the abandoned future.
      this.truncateAfter(at);
      this.headTickValue = at;
      if (at < this.oldestTickValue) this.oldestTickValue = at;
    } else {
      this.headTickValue = at;
      if (at - this.oldestTickValue >= this.capacity) {
        this.oldestTickValue = at - this.capacity + 1;
      }
    }

    // Day recording resumes at the write head, so no Night cursor is active.
    this.cursorTickValue = null;
    this.frames[this.slot(at)] = { tick: at, world: cloneRewindableState(state) };
  }

  /** Explicit tick-first form for callers that keep their own clock. */
  recordAt(tick: number, state: RewindableState): void {
    this.record(state, tick);
  }

  /** Collection-vocabulary alias for `record(state, tick?)`. */
  push(state: RewindableState, tick?: number): void {
    this.record(state, tick);
  }

  /**
   * Read the frame at `tick` and move the Night cursor there. Reads older than
   * the ring floor hold at the oldest frame instead of falling out of history.
   */
  readAt(tick: number = this.cursorTick): RewindableState {
    if (!this.hasFrame) {
      throw new RangeError('RewindBuffer has no frames to read');
    }
    if (!Number.isInteger(tick)) {
      throw new RangeError('RewindBuffer ticks must be integers');
    }
    if (tick > this.headTickValue) {
      throw new RangeError(`Tick ${tick} has not been recorded yet`);
    }

    const target = Math.max(tick, this.oldestTickValue);
    this.cursorTickValue = target;
    return this.readFrame(target);
  }

  /** Begin Night at the current write head and return that frame. */
  beginNight(): RewindableState {
    if (!this.hasFrame) {
      throw new RangeError('RewindBuffer has no frames to rewind');
    }
    this.cursorTickValue = this.headTickValue;
    return this.readFrame(this.headTickValue);
  }

  /** Alias for entering Night from the Day/Night vocabulary. */
  enterNight(): RewindableState {
    return this.beginNight();
  }

  /** Frame under the Night cursor, without moving it. */
  current(): RewindableState {
    return this.readAt(this.cursorTick);
  }

  /**
   * Advance Night by one tick: the read cursor retreats one frame, or holds at
   * the buffer floor once the past has been exhausted.
   */
  stepBack(): RewindableState {
    if (!this.hasFrame) {
      throw new RangeError('RewindBuffer has no frames to rewind');
    }
    const current = this.cursorTickValue ?? this.headTickValue;
    const target = Math.max(this.oldestTickValue, current - 1);
    this.cursorTickValue = target;
    return this.readFrame(target);
  }

  /** Verb alias for one Night step back. */
  rewind(): RewindableState {
    return this.stepBack();
  }

  /**
   * Night -> Day: the current read position becomes the write head and every
   * later frame is discarded, so recording resumes along the new branch.
   */
  resumeFrom(tick: number = this.cursorTick): void {
    if (!this.hasFrame) {
      throw new RangeError('RewindBuffer has no frames to resume from');
    }
    if (!Number.isInteger(tick) || !this.hasTick(tick)) {
      throw new RangeError(`Tick ${tick} is not in the rewind history`);
    }
    this.truncateAfter(tick);
    this.headTickValue = tick;
    this.cursorTickValue = tick;
  }

  /** Alias for the resume action in the Day/Night table. */
  resume(tick?: number): void {
    this.resumeFrom(tick);
  }

  /** Night -> Day spelled out; same truncation as `resumeFrom`. */
  resumeDay(tick?: number): void {
    this.resumeFrom(tick);
  }

  /** Discard every frame after `tick` so Day resumes on a new branch. */
  truncate(tick?: number): void {
    this.resumeFrom(tick);
  }

  /**
   * Ticks behind the write head; the oldest retained frame is capacity - 1.
   * With no argument this is the oldest frame's age, the depth of history
   * still available to Night.
   */
  ageOf(tick: number = this.oldestTick): number {
    if (!this.hasFrame) return 0;
    if (!Number.isInteger(tick)) {
      throw new RangeError('RewindBuffer ticks must be integers');
    }
    const target = Math.min(
      Math.max(tick, this.oldestTickValue),
      this.headTickValue,
    );
    return this.headTickValue - target;
  }

  hasTick(tick: number): boolean {
    if (!this.hasFrame || !Number.isInteger(tick)) return false;
    if (tick < this.oldestTickValue || tick > this.headTickValue) return false;
    const frame = this.frames[this.slot(tick)];
    return frame !== undefined && frame.tick === tick;
  }

  clear(): void {
    this.frames.fill(undefined);
    this.headTickValue = 0;
    this.oldestTickValue = 0;
    this.cursorTickValue = null;
    this.hasFrame = false;
  }

  private slot(tick: number): number {
    return tick % this.capacityValue;
  }

  private readFrame(tick: number): RewindableState {
    const frame = this.frames[this.slot(tick)];
    if (!frame || frame.tick !== tick) {
      throw new RangeError(`Tick ${tick} is not in the rewind history`);
    }
    return cloneRewindableState(frame.world);
  }

  private truncateAfter(tick: number): void {
    for (let index = 0; index < this.frames.length; index += 1) {
      const frame = this.frames[index];
      if (frame !== undefined && frame.tick > tick) {
        this.frames[index] = undefined;
      }
    }
    if (this.cursorTickValue !== null && this.cursorTickValue > tick) {
      this.cursorTickValue = tick;
    }
  }
}

export function createRewindBuffer(
  capacityTicks: RewindBufferCapacityArg = REWIND_CAPACITY,
): RewindBuffer {
  return new RewindBuffer(capacityTicks);
}

export default RewindBuffer;
