import type { RewindableState } from './types';

/** Six seconds of history at the fixed 60 Hz simulation rate. */
export const REWIND_CAPACITY = 360;
/** Ten seconds of history while Assist mode is enabled. */
export const ASSIST_REWIND_CAPACITY = 600;

export const REWIND_CAPACITY_TICKS = REWIND_CAPACITY;
export const ASSIST_REWIND_CAPACITY_TICKS = ASSIST_REWIND_CAPACITY;

interface RewindFrame {
  tick: number;
  world: RewindableState;
}

/**
 * Copy every entity so a recorded frame cannot alias the live world. Entity
 * fields are flat by contract, so one spread per entity is a complete snapshot.
 */
export function cloneRewindableState(state: RewindableState): RewindableState {
  return {
    movers: state.movers.map((mover) => ({ ...mover })),
    crumbles: state.crumbles.map((crumble) => ({ ...crumble })),
    enemies: state.enemies.map((enemy) => ({ ...enemy })),
    projectiles: state.projectiles.map((projectile) => ({ ...projectile })),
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
  readonly capacity: number;

  private readonly frames: Array<RewindFrame | undefined>;
  private headTickValue = 0;
  private oldestTickValue = 0;
  private cursorTickValue: number | null = null;
  private hasFrame = false;

  constructor(capacityTicks: number = REWIND_CAPACITY) {
    if (!Number.isInteger(capacityTicks) || capacityTicks <= 0) {
      throw new RangeError('RewindBuffer capacity must be a positive integer');
    }
    this.capacity = capacityTicks;
    this.frames = new Array<RewindFrame | undefined>(capacityTicks);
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

  get isFull(): boolean {
    return this.size === this.capacity;
  }

  /** Constructor-vocabulary alias; `capacity` stays the canonical field. */
  get capacityTicks(): number {
    return this.capacity;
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

  /** Ticks behind the write head; the oldest retained frame is capacity - 1. */
  ageOf(tick: number = this.headTick): number {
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
    return tick % this.capacity;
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
  capacityTicks: number = REWIND_CAPACITY,
): RewindBuffer {
  return new RewindBuffer(capacityTicks);
}

export default RewindBuffer;
