export type GameMode = 'day' | 'night';

export type SimStatus = 'playing' | 'dead' | 'complete';

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
  facing: -1 | 1;
  /** Remaining coyote-time ticks after leaving a ledge. */
  coyoteTicks: number;
  /** Remaining buffered-jump ticks after a press. */
  jumpBufferTicks: number;
  /** Remaining swap-cooldown ticks. */
  swapCooldownTicks: number;
}

export interface MoverState {
  id: string;
  x: number;
  y: number;
  /** Position in the mover's waypoint cycle, in fixed ticks. */
  phaseTicks?: number;
}

export interface CrumbleState {
  id: string;
  /** 1 = intact, 0 = fully collapsed. */
  integrity: number;
  collapsed: boolean;
  /** Set once the player has stood on the crumble; without it no collapse starts. */
  triggered?: boolean;
  /** Collapse countdown progress in fixed ticks. */
  elapsedTicks?: number;
  /** Restore countdown progress in fixed ticks after a collapse. */
  goneTicks?: number;
}

export interface EnemyState {
  id: string;
  x: number;
  y: number;
  direction: -1 | 1;
  /**
   * Fixed ticks travelled along the authored path. Positions are sampled from
   * this integer rather than accumulated, so a Night retreat reproduces a Day
   * position bit-for-bit. Older/hand-built states may omit it; the entity
   * projects their x/y back onto the path instead.
   */
  pathTicks?: number;
}

export interface ProjectileState {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  active: boolean;
}

/**
 * The finale's pursuer. It deliberately lives outside `RewindableState`: no
 * snapshot can restore it, so Night cannot un-chase the player.
 */
export interface ChaserState {
  id: string;
  x: number;
  y: number;
  direction: -1 | 1;
  /** Fixed ticks advanced since spawn; never decremented by Night. */
  ticks: number;
}

/**
 * The world slice that is recorded every Day tick and restored in Night.
 * Entity logic must keep all dynamic fields here so snapshots are complete.
 */
export interface RewindableState {
  movers: MoverState[];
  crumbles: CrumbleState[];
  enemies: EnemyState[];
  projectiles: ProjectileState[];
}

/**
 * The never-rewound slice: the player, permanent collectibles/progress,
 * checkpoints, deaths and the level timer live outside the snapshot ring.
 */
export interface PersistentState {
  player: PlayerState;
  /** The finale chaser, or null on every level without one. */
  chaser: ChaserState | null;
  collectedSparks: string[];
  openedDoors: string[];
  activatedCheckpoints: string[];
  deaths: number;
  timerTicks: number;
}

export interface SimState {
  /** Integer fixed-step clock; the only time source the sim trusts. */
  tick: number;
  mode: GameMode;
  status: SimStatus;
  world: RewindableState;
  persistent: PersistentState;
}

/** Runtime field mirrors for validators and JS probes; the types above stay canonical. */
export const REWINDABLE_STATE_FIELDS = [
  'movers',
  'crumbles',
  'enemies',
  'projectiles',
] as const;

export const PERSISTENT_STATE_FIELDS = [
  'player',
  'chaser',
  'collectedSparks',
  'openedDoors',
  'activatedCheckpoints',
  'deaths',
  'timerTicks',
] as const;

export const SIM_STATE_FIELDS = [
  'tick',
  'mode',
  'status',
  'world',
  'persistent',
] as const;

export const RewindableState = {
  fields: REWINDABLE_STATE_FIELDS,
} as const;

export const PersistentState = {
  fields: PERSISTENT_STATE_FIELDS,
} as const;

export const SimState = {
  fields: SIM_STATE_FIELDS,
} as const;

export function createInitialPlayerState(
  overrides: Partial<PlayerState> = {},
): PlayerState {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    grounded: false,
    facing: 1,
    coyoteTicks: 0,
    jumpBufferTicks: 0,
    swapCooldownTicks: 0,
    ...overrides,
  };
}

export function createEmptyRewindableState(): RewindableState {
  return { movers: [], crumbles: [], enemies: [], projectiles: [] };
}

export function createInitialPersistentState(
  overrides: Partial<PersistentState> = {},
): PersistentState {
  return {
    player: createInitialPlayerState(overrides.player),
    chaser: null,
    collectedSparks: [],
    openedDoors: [],
    activatedCheckpoints: [],
    deaths: 0,
    timerTicks: 0,
    ...overrides,
  };
}

export function createInitialSimState(
  overrides: Partial<SimState> = {},
): SimState {
  return {
    tick: 0,
    mode: 'day',
    status: 'playing',
    world: createEmptyRewindableState(),
    persistent: createInitialPersistentState(),
    ...overrides,
  };
}
