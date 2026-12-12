import {
  activateCheckpoint,
  assistCheckpoint as levelAssistCheckpoint,
  checkpointsForAssist,
  checkpointPosition,
  isCheckpointActive,
  parseCheckpointIndex,
  playerTouchesCheckpoint,
} from '../entities/Checkpoint.ts';
import {
  crumbleSolids,
  createCrumbleStates,
  updateCrumbles,
} from '../entities/Crumble.ts';
import {
  chaserOverlapsPlayer,
  createChaserState,
  stepChaser,
} from '../entities/Chaser.ts';
import {
  createEnemyStates,
  updateEnemies,
  findEnemyHit,
} from '../entities/Enemy.ts';
import { enterGoal } from '../entities/Goal.ts';
import {
  advanceMover,
  carryPlayerWithMover,
  riderOnMover,
} from '../entities/Mover.ts';
import {
  collectNextSpark as collectNextSparkInState,
  collectSpark,
  isSparkCollected,
  playerTouchesSpark,
  sparkMask,
} from '../entities/Spark.ts';
import {
  createInitialProjectiles,
  stepProjectiles,
} from '../entities/Projectile.ts';
import type { InputFrame } from '../input/InputFrame.ts';
import type { LevelDef, Rect, SolidDef, Vec2 } from '../levels/types.ts';
import { assistTimeScale } from '../game/Game.ts';
import type { SimEvent } from './events.ts';
import { acceptSwap, normalizeInput, stepPlayer } from './Player.ts';
import {
  ASSIST_REWIND_CAPACITY,
  REWIND_CAPACITY,
  RewindBuffer,
  cloneRewindableState,
} from './RewindBuffer.ts';
import {
  World,
  overlaps,
  playerAabb,
  type LevelInput,
} from './World.ts';
import type {
  ChaserState,
  GameMode,
  PlayerState,
  RewindableState,
  SimState,
} from './types.ts';
import {
  createEmptyRewindableState,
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

/** 60 ms freeze-frame at the fixed 60 Hz rate; four ticks is 66.7 ms. */
export const DEATH_FREEZE_MS = 60;
export const DEATH_FREEZE_SECONDS = DEATH_FREEZE_MS / 1000;
export const DEATH_FREEZE_TICKS = Math.ceil(DEATH_FREEZE_SECONDS * 60);
export const RESPAWN_DELAY_TICKS = DEATH_FREEZE_TICKS;
export const RESPAWN_TICKS = DEATH_FREEZE_TICKS;
/** The whole death -> playable respawn must stay below this budget. */
export const RESPAWN_BUDGET_MS = 500;
export const RESPAWN_BUDGET_SECONDS = RESPAWN_BUDGET_MS / 1000;
export const RESPAWN_BUDGET_TICKS = RESPAWN_BUDGET_SECONDS * 60;
/** Below every solid by this much is a fall-out, not a deep pit. */
export const FALL_OUT_DEPTH = 8;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Kill plane derived from the level's lowest authored surface. A platform
 * level may sit at any height; falling this far below its floor is fatal.
 */
export function fallOutY(
  level: Pick<LevelDef, 'spawn' | 'solids'>,
): number {
  let lowest = Infinity;
  for (const solid of level.solids ?? []) {
    if (!Number.isFinite(solid.y)) continue;
    lowest = Math.min(lowest, solid.y);
  }
  const spawnY = finite(level.spawn?.y, 0);
  const base = Number.isFinite(lowest) ? Math.min(lowest, spawnY) : spawnY;
  return base - FALL_OUT_DEPTH;
}

/** Hazard rects may arrive as `hazards` or the `spikes` alias. */
export function levelHazards(level: LevelDef): Rect[] {
  const hazards = Array.isArray(level.hazards) ? level.hazards : [];
  const spikes = Array.isArray(level.spikes) ? level.spikes : [];
  return [...hazards, ...spikes];
}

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
  /** History the Night layer reads back through; Day records into it. */
  readonly rewindBuffer: RewindBuffer;
  world: World;
  state: SimState;

  private assistValue: boolean;
  /** Authored checkpoints, kept separate so Assist can append without moving indices. */
  private baseCheckpoints: Vec2[] = [];
  private assistCheckpointPoint: Vec2 | null = null;
  private readonly playerOverrides: Partial<PlayerState>;
  /** World snapshot captured the moment the latest checkpoint was touched. */
  private checkpointWorld: RewindableState = createEmptyRewindableState();
  private respawnPoint: Vec2 = { x: 0, y: 0 };
  private respawnCheckpointIndex: number | null = null;
  private checkpointMode: GameMode = 'day';
  private deathFreezeRemaining = 0;

  constructor(
    levelOrOptions?: SimLevelInput | SimOptions,
    options: SimOptions = {},
  ) {
    const resolved = resolveConstructorArgs(levelOrOptions, options);
    this.assistValue = Boolean(resolved.options.assist);
    // Built before the first state so buildState can seed tick 0.
    this.rewindBuffer = new RewindBuffer(
      this.assistValue ? ASSIST_REWIND_CAPACITY : REWIND_CAPACITY,
    );
    this.playerOverrides = {
      ...pickPlayerFields(resolved.options),
      ...(resolved.options.player ?? {}),
      ...(resolved.options.spawn
        ? { x: resolved.options.spawn.x, y: resolved.options.spawn.y }
        : {}),
    };
    this.world = new World(resolved.level ?? resolved.options.level);
    this.captureAssistCheckpoint();
    this.state = this.buildState();
  }

  /**
   * Assist is live shell state, not a constructor-only flag: a mid-run toggle
   * changes the speed scale, the ring depth and the extra checkpoint without
   * rebuilding the level.
   */
  get assist(): boolean {
    return this.assistValue;
  }

  set assist(enabled: boolean) {
    this.setAssist(enabled);
  }

  get assistEnabled(): boolean {
    return this.assistValue;
  }

  /** Wall-clock multiplier the shell applies; sim ticks stay at 1/60 s. */
  get speedScale(): number {
    return assistTimeScale(this.assistValue);
  }

  get timeScale(): number {
    return this.speedScale;
  }

  /** Effective level data, including the Assist-only checkpoint when enabled. */
  get level(): LevelDef {
    return this.world.level;
  }

  get effectiveLevel(): LevelDef {
    return this.world.level;
  }

  get checkpoints(): Vec2[] {
    return this.world.level.checkpoints.map((checkpoint) => ({
      ...checkpoint,
    }));
  }

  get assistCheckpoint(): Vec2 | null {
    return this.assistValue && this.assistCheckpointPoint
      ? { ...this.assistCheckpointPoint }
      : null;
  }

  get extraCheckpoint(): Vec2 | null {
    return this.assistCheckpoint;
  }

  get alternateCheckpoint(): Vec2 | null {
    return this.assistCheckpoint;
  }

  setAssist(enabled: boolean): boolean {
    const next = Boolean(enabled);
    if (next === this.assistValue) return this.assistValue;
    this.assistValue = next;
    this.rewindBuffer.setCapacity(
      next ? ASSIST_REWIND_CAPACITY : REWIND_CAPACITY,
    );
    this.applyAssistCheckpoints();
    if (!next) this.demoteAssistRespawn();
    return this.assistValue;
  }

  setAssistEnabled(enabled: boolean): boolean {
    return this.setAssist(enabled);
  }

  toggleAssist(): boolean {
    return this.setAssist(!this.assistValue);
  }

  private captureAssistCheckpoint(): void {
    this.baseCheckpoints = this.world.level.checkpoints.map((checkpoint) => ({
      ...checkpoint,
    }));
    this.assistCheckpointPoint = levelAssistCheckpoint(this.world.level);
    this.applyAssistCheckpoints();
  }

  /** Rebuild the effective list from authored data so toggles are idempotent. */
  private applyAssistCheckpoints(): void {
    this.world.level.checkpoints = checkpointsForAssist(
      {
        ...this.world.level,
        checkpoints: this.baseCheckpoints,
        assistCheckpoint: this.assistCheckpointPoint,
      },
      this.assistValue,
    );
  }

  /**
   * Turning Assist off removes the extra index; if the run was parked on it,
   * fall back to the last authored checkpoint instead of silently using spawn.
   */
  private demoteAssistRespawn(): void {
    if (
      this.respawnCheckpointIndex === null ||
      this.respawnCheckpointIndex < this.baseCheckpoints.length
    ) {
      return;
    }
    const activated = this.state.persistent.activatedCheckpoints;
    let fallback: number | null = null;
    for (let cursor = activated.length - 1; cursor >= 0; cursor -= 1) {
      const index = parseCheckpointIndex(activated[cursor]);
      if (index !== null && index < this.baseCheckpoints.length) {
        fallback = index;
        break;
      }
    }
    this.respawnCheckpointIndex = fallback;
    this.respawnPoint =
      fallback === null
        ? { ...this.world.level.spawn }
        : { ...this.baseCheckpoints[fallback] };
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
    // Tick 0 is live history: the cannon's first round sits at the muzzle so a
    // rewind to the opening frame restores a bullet, not an empty lane.
    state.world.projectiles = createInitialProjectiles(
      this.world.level,
      state.mode,
    );
    state.world.movers = this.world.resetMovers();
    state.world.crumbles = createCrumbleStates(this.world.level);
    // Tick 0 is the stalker's opening patrol position, recorded with the
    // rest of the world so Night can rewind it back to the level start.
    state.world.enemies = createEnemyStates(this.world.level);
    // The chaser is the one entity outside the ring: it starts at its
    // authored position in persistent state and is never recorded.
    state.persistent.chaser = createChaserState(this.world.level);
    this.syncCrumbleSolids(state);
    this.world.settlePlayer(state.persistent.player, state.mode);
    this.rewindBuffer.clear();
    this.rewindBuffer.record(state.world, 0);
    this.checkpointWorld = cloneRewindableState(state.world);
    this.respawnPoint = { x: spawn.x, y: spawn.y };
    this.respawnCheckpointIndex = null;
    this.checkpointMode = state.mode;
    this.deathFreezeRemaining = 0;
    return state;
  }

  /**
   * Snapshot mover positions plus whether the player stands on each mover
   * before this tick advances (Day) or restores (Night) them, so the carry
   * delta can be applied afterwards.
   */
  private captureMoverCarry(mode: GameMode) {
    const player = this.state.persistent.player;
    const rider = { ...playerAabb(player), grounded: player.grounded };
    const before = new Map<string, { x: number; y: number; standing: boolean }>();
    for (const mover of this.state.world.movers) {
      const def = this.world.level.movers.find(
        (candidate) => candidate.id === mover.id,
      );
      const standing = Boolean(
        def &&
          this.world.isActive(def, mode) &&
          riderOnMover(rider, def, mover),
      );
      before.set(mover.id, { x: mover.x, y: mover.y, standing });
    }
    return before;
  }

  /**
   * A rider moves with every mover it stands on, in either direction of
   * travel. Two platforms can share the rider's footprint, so each standing
   * mover contributes its own delta instead of the first one ending the carry.
   */
  private applyMoverCarry(
    before: ReturnType<Sim['captureMoverCarry']>,
  ): void {
    const player = this.state.persistent.player;
    for (const mover of this.state.world.movers) {
      const prior = before.get(mover.id);
      if (!prior?.standing) continue;
      carryPlayerWithMover(player, prior, mover);
    }
  }

  /** Day advances every mover one fixed tick before the player is resolved. */
  private advanceMovers(): void {
    for (const mover of this.state.world.movers) {
      const def = this.world.level.movers.find(
        (candidate) => candidate.id === mover.id,
      );
      if (def) advanceMover(mover, def, 1);
    }
  }

  /** Day advances every enemy one fixed tick before the player is resolved. */
  private advanceEnemies(): void {
    updateEnemies(this.state.world, this.world.level, {
      mode: 'day',
      ticks: 1,
    });
  }

  /**
   * The finale body advances on every tick, Day or Night. It is persistent
   * state, so a Night frame restore above cannot pull it backward.
   */
  private advanceChaser(): void {
    const def = this.world.level.chaser;
    const chaser = this.state.persistent.chaser;
    if (!def || !chaser) return;
    stepChaser(chaser, def, this.state.mode);
  }

  /**
   * Refresh the World's entity-owned solids from the current snapshot slice.
   * Called after Night restores a frame and after every Day crumble update, so
   * collision reads exactly the entity state the snapshot records.
   */
  private syncCrumbleSolids(state: SimState = this.state): void {
    this.world.setDynamicSolids(
      crumbleSolids(state.world, this.world.level, state.mode),
    );
  }

  private advanceCrumbles(): void {
    // Day only, like projectiles: in Night the ring frame is the authority
    // and stepping the restored clone would double-process the countdown.
    // Direct entity callers without a ring still get the Night retrace from
    // `stepCrumble` itself.
    if (this.state.mode !== 'day') return;
    updateCrumbles(
      this.state.world,
      this.world.level,
      this.state.persistent.player,
      this.state.mode,
    );
  }

  /** Alias for call sites that speak of "the buffer" rather than the field. */
  get buffer(): RewindBuffer {
    return this.rewindBuffer;
  }

  /** Ticks behind the write head for `tick` (oldest retained frame by default). */
  ageOf(tick?: number): number {
    return tick === undefined
      ? this.rewindBuffer.ageOf()
      : this.rewindBuffer.ageOf(tick);
  }

  get player(): PlayerState {
    return this.state.persistent.player;
  }

  /** The finale chaser, or null on levels that do not author one. */
  get chaser(): ChaserState | null {
    return this.state.persistent.chaser;
  }

  get chaserState(): ChaserState | null {
    return this.state.persistent.chaser;
  }

  getChaser(): ChaserState | null {
    return this.state.persistent.chaser;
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

  /** Remaining freeze ticks after a death; zero while alive. */
  get deathFreezeTicks(): number {
    return this.deathFreezeRemaining;
  }

  get isDead(): boolean {
    return this.state.status === 'dead' || this.deathFreezeRemaining > 0;
  }

  /** Latest checkpoint point, or the level spawn before any touch. */
  get respawnPosition(): Vec2 {
    return { ...this.respawnPoint };
  }

  get checkpoint(): Vec2 {
    return this.respawnPosition;
  }

  /** Y below which the player is considered fallen out of the level. */
  get killPlane(): number {
    return fallOutY(this.world.level);
  }

  /** Bitmask mirror of persistent spark progress (bit 0 = first spark). */
  get sparkMask(): number {
    return sparkMask(this.state, this.world.level.id);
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
    this.captureAssistCheckpoint();
    this.state = this.buildState();
  }

  reset(): void {
    this.state = this.buildState();
  }

  /** Grant one spark by index or id; true only on the first grant. */
  collectSparkAt(indexOrId: number | string): boolean {
    return collectSpark(this.state, indexOrId, this.world.level.id);
  }

  /**
   * Grant one spark: an index/id targets that spark; a no-arg call (or a
   * negative index, the debug sentinel) grants the lowest uncollected one.
   */
  collectSpark(indexOrId?: number | string): boolean {
    if (indexOrId === undefined) return this.collectNextSpark();
    if (typeof indexOrId === 'number' && indexOrId < 0) {
      return this.collectNextSpark();
    }
    return this.collectSparkAt(indexOrId);
  }

  /** Grant the lowest uncollected spark; false once all three are held. */
  collectNextSpark(): boolean {
    return collectNextSparkInState(this.state, this.world.level.id);
  }

  /** Activate one checkpoint by index or id; true only on first touch. */
  activateCheckpointAt(indexOrId: number | string): boolean {
    if (!activateCheckpoint(this.state, indexOrId, this.world.level.id)) {
      return false;
    }
    this.markCheckpoint(indexOrId);
    return true;
  }

  activateCheckpoint(indexOrId: number | string): boolean {
    return this.activateCheckpointAt(indexOrId);
  }

  getSparkMask(): number {
    return this.sparkMask;
  }

  getDeaths(): number {
    return this.state.persistent.deaths;
  }

  getTimerTicks(): number {
    return this.state.persistent.timerTicks;
  }

  /** Kill the player immediately. Returns false when already dead/complete. */
  die(): boolean {
    if (this.state.status !== 'playing' || this.deathFreezeRemaining > 0) {
      return false;
    }
    this.beginDeath();
    return true;
  }

  kill(): boolean {
    return this.die();
  }

  triggerDeath(): boolean {
    return this.die();
  }

  /** Skip the freeze and respawn now; used by restart/debug tooling. */
  respawnNow(): void {
    if (this.state.status !== 'dead' && this.deathFreezeRemaining === 0) return;
    this.respawnAtCheckpoint();
  }

  respawn(): void {
    this.respawnNow();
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
    const events: SimEvent[] = [];
    // The freeze frame is simulated time too: the timer is permanent progress
    // and keeps running while the player waits to respawn.
    if (this.state.status === 'dead') {
      this.advanceDeath();
      return events;
    }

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
    const wasGrounded = player.grounded;

    const decision = acceptSwap(player, this.state.mode, frame);
    this.state.mode = decision.mode;
    const swapped = decision.swapped;
    if (swapped) {
      events.push(decision.mode === 'night' ? 'SwappedNight' : 'SwappedDay');
    }

    // SimState is the canonical mover list (snapshots, renderer, and debug
    // reads all use it); keep the collision World's list the same array so
    // a replaced state list drives collision too.
    this.world.movers = this.state.world.movers;
    const carryBefore = this.captureMoverCarry(this.state.mode);

    // Night restores the world from the ring while the player keeps moving
    // forward; the player and persistent progress are never rewound.
    if (this.state.mode === 'night' && this.rewindBuffer.size > 0) {
      this.state.world = this.rewindBuffer.stepBack();
      // Collision follows the restored mover positions, not the abandoned Day
      // branch that was live before this tick.
      this.world.movers = this.state.world.movers;
    } else {
      this.advanceMovers();
      // Enemies advance only in Day; in Night the ring frame above is the
      // authority, so stepping the restored clone would double-process it.
      this.advanceEnemies();
    }
    this.applyMoverCarry(carryBefore);

    // Crumbles simulate only in Day. Night collision reads the restored frame
    // (synced just below), so the bridge reassembles backward frame by frame.
    this.advanceCrumbles();
    this.syncCrumbleSolids();

    // stepPlayer restores the pre-tick velocity on an accepted swap (unless a
    // jump fires), so the swap tick is exactly velocity-neutral.
    const result = stepPlayer(player, frame, this.world, {
      mode: this.state.mode,
      swapAccepted: swapped,
      dt,
    });

    if (result.jumped) events.push('Jumped');
    if (result.landed && !wasGrounded) events.push('Landed');

    if (this.state.mode === 'day') {
      // The buffer's clock is the level timeline, so emitter fire ticks follow
      // the true branch after a Night excursion instead of the never-rewound
      // sim tick. Night restores bullets from the ring and never re-fires.
      stepProjectiles(this.state.world, this.world.level, {
        mode: 'day',
        tick: this.rewindBuffer.cursorTick + 1,
        dt,
      });
    }

    this.advanceChaser();

    this.state.tick += 1;
    this.state.persistent.timerTicks += 1;

    this.collectSparkPickups(events);
    this.activateCheckpointPickups(events);

    if (enterGoal(this.state, this.world.level)) {
      events.push('DoorOpened', 'GoalReached');
      // Crossing the goal is the escape route's end: on the finale the
      // chaser is left behind rather than rewound away.
      if (this.state.persistent.chaser) events.push('ChaserEscaped');
    }

    if (
      this.state.status === 'playing' &&
      this.state.persistent.chaser &&
      chaserOverlapsPlayer(
        this.state.persistent.chaser,
        this.state.persistent.player,
      )
    ) {
      this.beginDeath();
      events.push('ChaserCaught');
      return events;
    }

    if (this.state.status === 'playing' && this.touchesHazard()) {
      // Progress collected on the fatal tick is already permanent: sparks and
      // checkpoints were recorded above, then the death counter increments.
      this.beginDeath();
      events.push('Died');
      return events;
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

  private collectSparkPickups(events: SimEvent[]): void {
    const sparks = this.world.level.sparks ?? [];
    for (let index = 0; index < sparks.length; index += 1) {
      if (isSparkCollected(this.state, index, this.world.level.id)) continue;
      if (!playerTouchesSpark(this.state.persistent.player, sparks[index])) {
        continue;
      }
      if (collectSpark(this.state, index, this.world.level.id)) {
        events.push('SparkCollected');
      }
    }
  }

  private activateCheckpointPickups(events: SimEvent[]): void {
    const checkpoints = this.world.level.checkpoints ?? [];
    for (let index = 0; index < checkpoints.length; index += 1) {
      if (isCheckpointActive(this.state, index, this.world.level.id)) continue;
      if (
        !playerTouchesCheckpoint(
          this.state.persistent.player,
          checkpoints[index],
        )
      ) {
        continue;
      }
      if (activateCheckpoint(this.state, index, this.world.level.id)) {
        this.markCheckpoint(index);
        events.push('Checkpoint');
      }
    }
  }

  private markCheckpoint(indexOrId: number | string): void {
    this.respawnPoint = checkpointPosition(this.state, this.world.level);
    // checkpointPosition reads the activated list; an explicit out-of-range id
    // still resolves to spawn rather than leaving a stale respawn point.
    if (
      typeof indexOrId === 'number' &&
      this.world.level.checkpoints[indexOrId]
    ) {
      const point = this.world.level.checkpoints[indexOrId];
      this.respawnPoint = { x: point.x, y: point.y };
    }
    this.checkpointWorld = cloneRewindableState(this.state.world);
    this.respawnCheckpointIndex =
      typeof indexOrId === 'number'
        ? indexOrId
        : parseCheckpointIndex(indexOrId);
    this.checkpointMode = this.state.mode;
  }

  /** Hazard contact in either layer: authored rects, enemies in their authored layer, live bullets. */
  private touchesHazard(): boolean {
    const player = this.state.persistent.player;
    if (player.y < fallOutY(this.world.level)) return true;
    const box = playerAabb(player);
    for (const hazard of levelHazards(this.world.level)) {
      if (overlaps(box, hazard)) return true;
    }
    const enemyBox = findEnemyHit(
      this.state.world.enemies,
      player,
      this.world.level,
      this.state.mode,
    );
    if (enemyBox) return true;
    const bulletBox = { x: 0, y: 0, width: 0.28, height: 0.28 };
    for (const projectile of this.state.world.projectiles) {
      if (!projectile.active) continue;
      bulletBox.x = projectile.x - bulletBox.width / 2;
      bulletBox.y = projectile.y - bulletBox.height / 2;
      if (overlaps(box, bulletBox)) return true;
    }
    return false;
  }

  private beginDeath(): void {
    this.state.status = 'dead';
    this.deathFreezeRemaining = DEATH_FREEZE_TICKS;
    const player = this.state.persistent.player;
    player.vx = 0;
    player.vy = 0;
    this.state.persistent.deaths += 1;
  }

  private advanceDeath(): void {
    this.state.tick += 1;
    this.state.persistent.timerTicks += 1;
    this.deathFreezeRemaining = Math.max(0, this.deathFreezeRemaining - 1);
    if (this.deathFreezeRemaining === 0) this.respawnAtCheckpoint();
  }

  /**
   * Restore the checkpoint world snapshot and rebuild the history ring from
   * it. Only the player and rewindable world reset; sparks, doors, checkpoints,
   * deaths and the timer are persistent and therefore survive by construction.
   */
  private respawnAtCheckpoint(): void {
    const player = this.state.persistent.player;
    player.x = this.respawnPoint.x;
    player.y = this.respawnPoint.y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.coyoteTicks = 0;
    player.jumpBufferTicks = 0;
    player.swapCooldownTicks = 0;
    this.state.mode = this.checkpointMode;
    this.state.world = cloneRewindableState(this.checkpointWorld);
    // Collision must follow the restored mover positions, not the pre-death ones.
    this.world.movers = this.state.world.movers;
    // A death is a fresh chase: the un-rewindable body returns to its authored
    // start with the run, so a respawn cannot be an immediate second catch.
    // Night still cannot move it backward.
    this.state.persistent.chaser = createChaserState(this.world.level);
    // The respawned snapshot owns the crumbles again, so collision must read
    // the restored integrity rather than the solids left over from the death.
    this.syncCrumbleSolids();
    this.world.settlePlayer(player, this.state.mode);
    this.state.status = 'playing';
    this.deathFreezeRemaining = 0;
    this.rewindBuffer.clear();
    this.rewindBuffer.record(this.state.world, this.state.tick);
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
