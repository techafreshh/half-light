import type { EmitterDef, Rect, Vec2 } from '../levels/types.ts';
import { SIM_TICK_SECONDS } from '../sim/Player.ts';
import type {
  GameMode,
  PlayerState,
  ProjectileState,
  RewindableState,
  SimState,
} from '../sim/types.ts';
import { overlaps, playerAabb } from '../sim/World.ts';

/**
 * Bullet hitbox in tile units. The renderer draws projectiles at 0.28, so the
 * lethal box must be the same size as the shape the player can see.
 */
export const PROJECTILE_WIDTH = 0.28;
export const PROJECTILE_HEIGHT = 0.28;

/** Fallbacks for hand-authored emitters that omit the tuning fields. */
export const DEFAULT_FIRE_INTERVAL_TICKS = 60;
export const DEFAULT_PROJECTILE_SPEED = 6;

/** Bullets retire once they are this far from the muzzle that fired them. */
export const PROJECTILE_RANGE_TILES = 64;

export interface EmitterConfig {
  /** Ticks between shots at the fixed 60 Hz rate; always a positive integer. */
  intervalTicks: number;
  /** Tiles per second along the normalized direction. */
  speed: number;
  direction: Vec2;
}

export type EmitterLevel = { emitters?: readonly EmitterDef[] };

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Unit firing direction. Authored vectors need not be normalized; a zero or
 * invalid vector fires to the right so an emitter is never inert by accident.
 */
export function normalizeDirection(direction: Vec2 | undefined): Vec2 {
  const x = finiteOr(direction?.x, 0);
  const y = finiteOr(direction?.y, 0);
  const length = Math.hypot(x, y);
  if (length <= 0) return { x: 1, y: 0 };
  return { x: x / length, y: y / length };
}

/** Resolve an authored emitter into the numbers the tick loop uses. */
export function resolveEmitter(emitter: EmitterDef): EmitterConfig {
  const authoredInterval = finiteOr(emitter.fireIntervalTicks, 0);
  const intervalTicks =
    authoredInterval >= 1
      ? Math.max(1, Math.round(authoredInterval))
      : DEFAULT_FIRE_INTERVAL_TICKS;
  const authoredSpeed = finiteOr(emitter.projectileSpeed, 0);
  const speed =
    authoredSpeed > 0 ? authoredSpeed : DEFAULT_PROJECTILE_SPEED;
  return {
    intervalTicks,
    speed,
    direction: normalizeDirection(emitter.direction),
  };
}

export function isEmitterActive(
  emitter: Pick<EmitterDef, 'mode'> | undefined,
  mode: GameMode,
): boolean {
  const emitterMode = emitter?.mode ?? 'both';
  return emitterMode === 'both' || emitterMode === mode;
}

/** Stable id shared with the renderer, which matches ids by emitter prefix. */
export function projectileId(emitterId: string, shotIndex: number): string {
  return `${emitterId}-shot-${shotIndex}`;
}

/** Build one bullet at the muzzle, aimed along the emitter's direction. */
export function createProjectile(
  emitter: EmitterDef,
  shotIndex = 0,
): ProjectileState {
  const { direction, speed } = resolveEmitter(emitter);
  return {
    id: projectileId(emitter.id, shotIndex),
    x: emitter.position.x,
    y: emitter.position.y,
    vx: direction.x * speed,
    vy: direction.y * speed,
    active: true,
  };
}

/**
 * Tick-0 shots: an emitter that fires every N ticks also has a round at the
 * muzzle when the level starts, so a level's opening frame is already live
 * history and a rewind never reads an empty cannon. Sim records these into the
 * tick-0 snapshot.
 */
export function createInitialProjectiles(
  level: EmitterLevel,
  mode: GameMode = 'day',
): ProjectileState[] {
  const projectiles: ProjectileState[] = [];
  for (const emitter of level.emitters ?? []) {
    if (!isEmitterActive(emitter, mode)) continue;
    projectiles.push(createProjectile(emitter, 0));
  }
  return projectiles;
}

export interface ProjectileStepOptions {
  mode?: GameMode;
  /** Timeline tick being recorded; emitters fire when it is a multiple of the interval. */
  tick?: number;
  /** Seconds advanced; defaults to the fixed 1/60 s simulation step. */
  dt?: number;
  /** Allow new shots this step; defaults to true in Day and false in Night. */
  spawn?: boolean;
}

export type ProjectileStepArg = GameMode | ProjectileStepOptions;

function resolveStepOptions(
  argument: ProjectileStepArg | undefined,
): Required<Pick<ProjectileStepOptions, 'mode' | 'dt' | 'spawn'>> & {
  tick?: number;
} {
  const options =
    typeof argument === 'string' ? { mode: argument } : argument ?? {};
  const mode = options.mode ?? 'day';
  const authoredDt = finiteOr(options.dt, 0);
  return {
    mode,
    dt: authoredDt > 0 ? authoredDt : SIM_TICK_SECONDS,
    spawn: options.spawn ?? mode === 'day',
    ...(Number.isInteger(options.tick) && (options.tick as number) >= 0
      ? { tick: options.tick }
      : {}),
  };
}

/** The emitter a bullet came from, by the same prefix rule the renderer uses. */
export function emitterForProjectile(
  level: EmitterLevel,
  projectileIdValue: string,
): EmitterDef | undefined {
  return (level.emitters ?? []).find(
    (emitter) =>
      projectileIdValue === emitter.id ||
      projectileIdValue.startsWith(`${emitter.id}-`) ||
      projectileIdValue.startsWith(`${emitter.id}:`),
  );
}

function retireOutOfRange(
  projectiles: ProjectileState[],
  level: EmitterLevel,
): void {
  for (const projectile of projectiles) {
    if (!projectile.active) continue;
    const emitter = emitterForProjectile(level, projectile.id);
    if (!emitter) continue;
    const dx = projectile.x - emitter.position.x;
    const dy = projectile.y - emitter.position.y;
    if (dx * dx + dy * dy > PROJECTILE_RANGE_TILES * PROJECTILE_RANGE_TILES) {
      projectile.active = false;
    }
  }
}

/**
 * Advance the world's bullets one fixed tick.
 *
 * Day integrates each active bullet and spawns the emitter's scheduled shot.
 * Night is the same flight played backward: at home the recorded snapshots
 * already carry the exact past position, while a direct caller without a
 * RewindBuffer gets the equivalent straight-line retrace here. Sim never calls
 * the Night branch because the ring is the authority for restored positions.
 */
export function stepProjectiles(
  world: RewindableState,
  level: EmitterLevel,
  argument?: ProjectileStepArg,
): ProjectileState[] {
  const options = resolveStepOptions(argument);
  if (!Array.isArray(world.projectiles)) world.projectiles = [];
  const projectiles = world.projectiles;
  const direction = options.mode === 'night' ? -1 : 1;

  for (const projectile of projectiles) {
    if (!projectile.active) continue;
    projectile.x += projectile.vx * options.dt * direction;
    projectile.y += projectile.vy * options.dt * direction;
  }

  if (options.spawn && options.tick !== undefined) {
    for (const emitter of level.emitters ?? []) {
      if (!isEmitterActive(emitter, options.mode)) continue;
      const { intervalTicks } = resolveEmitter(emitter);
      if (options.tick % intervalTicks !== 0) continue;
      const id = projectileId(emitter.id, options.tick / intervalTicks);
      // A resumed branch can replay a fire tick; the recorded bullet wins.
      if (projectiles.some((projectile) => projectile.id === id)) continue;
      projectiles.push(createProjectile(emitter, options.tick / intervalTicks));
    }
  }

  retireOutOfRange(projectiles, level);
  return projectiles;
}

/** Bullet collision rect with the bottom-left origin level rects use. */
export function projectileRect(
  projectile: Pick<ProjectileState, 'x' | 'y'>,
): Rect {
  return {
    x: projectile.x - PROJECTILE_WIDTH / 2,
    y: projectile.y - PROJECTILE_HEIGHT / 2,
    width: PROJECTILE_WIDTH,
    height: PROJECTILE_HEIGHT,
  };
}

export function projectileOverlapsPlayer(
  projectile: Pick<ProjectileState, 'x' | 'y' | 'active'>,
  player: PlayerState,
): boolean {
  if (!projectile.active) return false;
  return overlaps(projectileRect(projectile), playerAabb(player));
}

/** First active bullet touching the player, or null. */
export function findProjectileHit(
  projectiles: readonly ProjectileState[],
  player: PlayerState,
): ProjectileState | null {
  for (const projectile of projectiles) {
    if (projectileOverlapsPlayer(projectile, player)) return projectile;
  }
  return null;
}

/**
 * Hazards are lethal in both layers: the same contact that kills in Day kills
 * in Night, where the bullet is retracing an already-predictable path.
 * Returns the killing bullet only on the transition into death, so a tick
 * loop emits `Died` once even while the player remains in the path.
 */
export function killPlayerByProjectile(state: SimState): ProjectileState | null {
  if (state.status !== 'playing') return null;
  const hit = findProjectileHit(
    state.world.projectiles,
    state.persistent.player,
  );
  if (!hit) return null;
  state.status = 'dead';
  state.persistent.deaths += 1;
  return hit;
}

/** Emitter aliases for the vocabulary the level data and issue use. */
export const emitterConfig = resolveEmitter;
export const spawnProjectile = createProjectile;
export const stepEmitters = stepProjectiles;
export const updateProjectiles = stepProjectiles;
export const projectileHit = findProjectileHit;
export const projectileHitsPlayer = findProjectileHit;
export const hitPlayerWithProjectile = killPlayerByProjectile;
export const applyProjectileHits = killPlayerByProjectile;
export const projectileCollision = projectileOverlapsPlayer;
