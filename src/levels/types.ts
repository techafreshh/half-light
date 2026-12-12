/** Tile-space position. Level units are tiles, with y growing upward. */
export interface Vec2 {
  x: number;
  y: number;
}

/** Axis-aligned rectangle in tile space. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** "both" geometry exists in Day and Night; the other modes are layer-only. */
export type LevelMode = 'day' | 'night' | 'both';

export interface SolidDef extends Rect {
  mode?: LevelMode;
}

export interface MoverDef {
  id: string;
  rect: Rect;
  /** Waypoints the platform visits, in order. */
  waypoints: Vec2[];
  /** Seconds for one complete there-and-back cycle. */
  periodSeconds: number;
  /** Seconds of the cycle already elapsed at level start. */
  phaseSeconds?: number;
  mode?: LevelMode;
}

export interface CrumbleDef {
  id: string;
  rect: Rect;
  /** Seconds between first contact and collapse. */
  collapseDelaySeconds: number;
  /** Seconds the platform stays gone before reassembling. */
  restoreDelaySeconds?: number;
  mode?: LevelMode;
}

export interface EnemyDef {
  id: string;
  /** Patrol or advance path; the first point is the spawn position. */
  path: Vec2[];
  speedTilesPerSecond: number;
  mode?: LevelMode;
}

export interface EmitterDef {
  id: string;
  position: Vec2;
  /** Direction of fire in Day; projectiles retrace their path in Night. */
  direction: Vec2;
  /** Ticks between shots at the fixed 60 Hz simulation rate. */
  fireIntervalTicks: number;
  projectileSpeed: number;
  mode?: LevelMode;
}

export interface HintDef {
  at: Vec2;
  text: string;
}

/**
 * The finale's black shape. Unlike every other entity it is not authored as a
 * path or a layer-bound body: it walks a straight line forward and ignores
 * Day/Night because it lives outside the history the rewind ring records.
 */
export interface ChaserDef {
  id: string;
  start: Vec2;
  speedTilesPerSecond: number;
  /** Horizontal travel direction; the finale's shape advances right. */
  direction?: -1 | 1;
}

/**
 * Authored level data. Levels are TypeScript modules so the static build needs
 * no fetch, and every entity has a stable string id for saves and ghost runs.
 */
export interface LevelDef {
  id: string;
  name: string;
  spawn: Vec2;
  goal: Vec2;
  solids: SolidDef[];
  movers: MoverDef[];
  crumbles: CrumbleDef[];
  enemies: EnemyDef[];
  emitters: EmitterDef[];
  /** Exactly three hidden sparks per the design contract. */
  sparks: Vec2[];
  /** Ordered checkpoints; assist mode may add one extra later. */
  checkpoints: Vec2[];
  /** The finale's persistent pursuer; absent on every other level. */
  chaser?: ChaserDef | null;
  /** Optional spike/lava rects. Contact is lethal in either mode. */
  hazards?: Rect[];
  /** Alias some authored levels use for hazards; both are queried by Sim. */
  spikes?: Rect[];
  hints?: HintDef[];
  narrativeAfter?: string;
}

/** Runtime mirror of the LevelDef contract for validation and tests. */
export const LEVEL_DEF_FIELDS = [
  'id',
  'name',
  'spawn',
  'goal',
  'solids',
  'movers',
  'crumbles',
  'enemies',
  'emitters',
  'sparks',
  'checkpoints',
] as const;

export function isLevelDef(value: unknown): value is LevelDef {
  if (typeof value !== 'object' || value === null) return false;
  const level = value as Record<string, unknown>;
  return LEVEL_DEF_FIELDS.every((field) => field in level);
}

/**
 * Runtime mirror of the type contract so JS probes and validators can inspect
 * the required fields without a TypeScript compiler.
 */
export const LevelDef = {
  fields: LEVEL_DEF_FIELDS,
  is: isLevelDef,
} as const;
