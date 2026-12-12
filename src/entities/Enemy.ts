import type { EnemyDef, Rect, Vec2 } from '../levels/types.ts';
import { SIM_TICK_RATE, SIM_TICK_SECONDS } from '../sim/Player.ts';
import type {
  EnemyState,
  GameMode,
  PlayerState,
  RewindableState,
  SimState,
} from '../sim/types.ts';
import { overlaps, playerAabb } from '../sim/World.ts';

/**
 * Contact box in tile units. Sim has always killed on a 0.9 x 1 enemy box, and
 * the renderer draws the diamond inside it, so the hitbox the player sees is
 * never larger than the lethal one.
 */
export const ENEMY_WIDTH = 0.9;
export const ENEMY_HEIGHT = 1;

/** Enemies advance on the same fixed 60 Hz clock as movers and bullets. */
export const ENEMY_TICKS_PER_SECOND = SIM_TICK_RATE;

/** Authored speed fallback: a readable stalker, slower than a running player. */
export const DEFAULT_ENEMY_SPEED = 1.5;

const EPSILON = 1e-9;

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function pathPoints(def: Pick<EnemyDef, 'path'>): Vec2[] {
  if (!Array.isArray(def.path)) return [];
  return def.path
    .filter(
      (point) =>
        point &&
        Number.isFinite(point.x) &&
        Number.isFinite(point.y),
    )
    .map((point) => ({ x: point.x, y: point.y }));
}

/** Tiles per second along the path; invalid speeds fall back, never stop. */
export function enemySpeedTilesPerSecond(
  def: Pick<EnemyDef, 'speedTilesPerSecond'>,
): number {
  const speed = finiteOr(def.speedTilesPerSecond, 0);
  return speed > 0 ? speed : DEFAULT_ENEMY_SPEED;
}

/** Total polyline length; a single-point path has length zero. */
export function enemyPathLength(def: Pick<EnemyDef, 'path'>): number {
  const points = pathPoints(def);
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    );
  }
  return total;
}

function pointAtDistance(points: readonly Vec2[], distance: number): Vec2 {
  const first = points[0] ?? { x: 0, y: 0 };
  if (points.length === 1) return { x: first.x, y: first.y };

  let remaining = Math.max(0, distance);
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (remaining <= length || index === points.length - 1) {
      const t = length > 0 ? Math.min(1, remaining / length) : 0;
      return {
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
      };
    }
    remaining -= length;
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

/**
 * Enemy paths patrol: the stalker walks to the final waypoint and then back
 * to the first, over and over. Position is a pure function of the integer
 * `pathTicks`, which is what makes the Night retreat exact instead of
 * accumulated float drift.
 */
export function sampleEnemyPosition(
  def: Pick<EnemyDef, 'path' | 'speedTilesPerSecond'>,
  pathTicks: number,
): Vec2 {
  const points = pathPoints(def);
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return { x: points[0].x, y: points[0].y };

  const length = enemyPathLength(def);
  if (length <= 0) return { x: points[0].x, y: points[0].y };

  const ticks = Math.max(0, finiteOr(pathTicks, 0));
  const travel = (ticks * enemySpeedTilesPerSecond(def)) / ENEMY_TICKS_PER_SECOND;
  const period = length * 2;
  const wrapped = ((travel % period) + period) % period;
  const outward = wrapped <= length ? wrapped : period - wrapped;
  return pointAtDistance(points, outward);
}

/**
 * Facing along the path at this tick. Direction is derived from the path
 * phase, not from the current mode, so a restored Night frame and a directly
 * rewound state carry the same value for the same `pathTicks`.
 */
export function enemyDirectionAt(
  def: Pick<EnemyDef, 'path' | 'speedTilesPerSecond'>,
  pathTicks: number,
): -1 | 1 {
  const current = sampleEnemyPosition(def, pathTicks);
  const next = sampleEnemyPosition(def, pathTicks + 1);
  const dx = next.x - current.x;
  const dy = next.y - current.y;
  if (Math.abs(dx) > EPSILON) return dx > 0 ? 1 : -1;
  if (Math.abs(dy) > EPSILON) return dy > 0 ? 1 : -1;
  const previous = sampleEnemyPosition(def, Math.max(0, pathTicks - 1));
  const backX = current.x - previous.x;
  const backY = current.y - previous.y;
  if (Math.abs(backX) > EPSILON) return backX > 0 ? 1 : -1;
  if (Math.abs(backY) > EPSILON) return backY > 0 ? 1 : -1;
  return 1;
}

/**
 * Recover the path clock from a position. Only used for hand-built states that
 * omit `pathTicks`; recorded states keep their integer clock.
 */
export function enemyPathTicksAt(
  def: Pick<EnemyDef, 'path' | 'speedTilesPerSecond'>,
  x: number,
  y: number,
  direction?: -1 | 1,
): number {
  const points = pathPoints(def);
  const length = enemyPathLength(def);
  const speed = enemySpeedTilesPerSecond(def);
  if (points.length < 2 || length <= 0 || speed <= 0) return 0;

  const targetX = finiteOr(x, points[0].x);
  const targetY = finiteOr(y, points[0].y);
  let travelled = 0;
  let bestDistance = Infinity;
  const candidates: number[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const segmentLength = Math.hypot(dx, dy);
    const projection =
      segmentLength > 0
        ? Math.min(
            1,
            Math.max(
              0,
              ((targetX - from.x) * dx + (targetY - from.y) * dy) /
                (segmentLength * segmentLength),
            ),
          )
        : 0;
    const px = from.x + dx * projection;
    const py = from.y + dy * projection;
    const distance = Math.hypot(targetX - px, targetY - py);
    if (distance < bestDistance - EPSILON) {
      bestDistance = distance;
      candidates.length = 0;
      candidates.push(travelled + segmentLength * projection);
    } else if (Math.abs(distance - bestDistance) <= EPSILON) {
      candidates.push(travelled + segmentLength * projection);
    }
    travelled += segmentLength;
  }

  const period = length * 2;
  const ticksPerTile = ENEMY_TICKS_PER_SECOND / speed;
  const options: number[] = [];
  for (const distance of candidates) {
    const wrapped = ((distance % period) + period) % period;
    // A ping-pong path visits the same point once outbound and once home.
    options.push(wrapped * ticksPerTile, (period - wrapped) * ticksPerTile);
  }
  if (direction !== undefined) {
    const matching = options.find(
      (ticks) => enemyDirectionAt(def, ticks) === direction,
    );
    if (matching !== undefined) return matching;
  }
  return options[0] ?? 0;
}

function resolvePathTicks(
  state: Pick<EnemyState, 'x' | 'y' | 'direction' | 'pathTicks'>,
  def: EnemyDef,
): number {
  return typeof state.pathTicks === 'number' &&
    Number.isFinite(state.pathTicks)
    ? Math.max(0, state.pathTicks)
    : enemyPathTicksAt(def, state.x, state.y, state.direction);
}

/** Tick 0 sits at the first waypoint, exactly like a mover's start phase. */
export function createEnemyState(def: EnemyDef): EnemyState {
  const pathTicks = 0;
  const position = sampleEnemyPosition(def, pathTicks);
  return {
    id: def.id,
    x: position.x,
    y: position.y,
    direction: enemyDirectionAt(def, pathTicks),
    pathTicks,
  };
}

/** Level-ish shape for callers that pass a level or its enemy list. */
export type EnemyLevel = { enemies?: readonly EnemyDef[] };

function enemyDefs(
  defsOrLevel?: EnemyLevel | readonly EnemyDef[],
): readonly EnemyDef[] {
  const levelLike = defsOrLevel as EnemyLevel | undefined;
  return Array.isArray(defsOrLevel)
    ? defsOrLevel
    : (levelLike?.enemies ?? []);
}

export function createEnemyStates(
  defsOrLevel: EnemyLevel | readonly EnemyDef[],
): EnemyState[] {
  return enemyDefs(defsOrLevel).map(createEnemyState);
}

/** Enemies exist only in their authored layer; `both` is the default. */
export function isEnemyInMode(
  def: Pick<EnemyDef, 'mode'> | undefined,
  mode: GameMode,
): boolean {
  const defMode = def?.mode ?? 'both';
  return defMode === 'both' || defMode === mode;
}

/**
 * Runtime states carry no layer of their own: the authored def with the same
 * id decides, exactly as the renderer resolves visibility. A state whose id
 * has no def counts as `both`, matching `isEnemyInMode(undefined, mode)`.
 */
export function isEnemyStateInMode(
  state: Pick<EnemyState, 'id'>,
  levelOrDefs: EnemyLevel | readonly EnemyDef[] | undefined,
  mode: GameMode,
): boolean {
  const def = enemyDefs(levelOrDefs).find(
    (candidate) => candidate.id === state.id,
  );
  return isEnemyInMode(def, mode);
}

/**
 * Advance (positive ticks) or retreat (negative ticks) along the path. Both
 * directions write the same absolute clock, so `advance(+1)` after
 * `advance(-1)` lands on the same sampled position.
 */
export function advanceEnemy(
  state: EnemyState,
  def: EnemyDef,
  ticks = 1,
): EnemyState {
  const step = Number.isFinite(ticks) ? Math.trunc(ticks) : 1;
  const current = resolvePathTicks(state, def);
  const next = Math.max(0, current + step);
  const position = sampleEnemyPosition(def, next);
  state.x = position.x;
  state.y = position.y;
  state.direction = enemyDirectionAt(def, next);
  state.pathTicks = next;
  return state;
}

/** Options form of the entity step arguments; negative ticks retrace Night. */
export interface EnemyStepOptions {
  mode?: GameMode;
  ticks?: number;
  tickCount?: number;
  /** Seconds to travel; converted at the fixed 60 Hz rate. */
  dt?: number;
}

export type EnemyStepArg = GameMode | number | EnemyStepOptions;

function resolveEnemyStep(argument?: EnemyStepArg): {
  mode: GameMode;
  ticks: number;
} {
  if (argument === undefined) return { mode: 'day', ticks: 1 };
  if (typeof argument === 'string') {
    return { mode: argument, ticks: argument === 'night' ? -1 : 1 };
  }
  if (typeof argument === 'number') {
    if (!Number.isFinite(argument)) return { mode: 'day', ticks: 1 };
    const ticks = Math.trunc(argument);
    return { mode: ticks < 0 ? 'night' : 'day', ticks };
  }
  const options = argument as EnemyStepOptions;
  const mode = options.mode ?? 'day';
  const authored = options.ticks ?? options.tickCount;
  const ticks =
    typeof authored === 'number' && Number.isFinite(authored)
      ? Math.trunc(authored)
      : typeof options.dt === 'number' && Number.isFinite(options.dt)
        ? Math.round(options.dt * ENEMY_TICKS_PER_SECOND)
        : 1;
  const signed = mode === 'night' ? -Math.abs(ticks) : ticks;
  return { mode: signed < 0 ? 'night' : 'day', ticks: signed };
}

/**
 * Advance one enemy tick. Day walks the path forward; Night walks the exact
 * same path backward — the direct-caller counterpart to the rewind ring, just
 * as `stepProjectiles` and `stepCrumble` retrace their own Night state.
 * Sim itself restores Night positions from snapshots and never calls this.
 */
export function stepEnemy(
  state: EnemyState,
  def: EnemyDef,
  argument?: EnemyStepArg,
): EnemyState {
  const { ticks } = resolveEnemyStep(argument);
  return advanceEnemy(state, def, ticks);
}

/** Apply each level enemy path to its matching runtime state. */
export function updateEnemies(
  world: RewindableState,
  levelOrDefs: EnemyLevel | readonly EnemyDef[],
  argument?: EnemyStepArg,
): EnemyState[] {
  const defs = enemyDefs(levelOrDefs);
  const { mode, ticks } = resolveEnemyStep(argument);
  const states: EnemyState[] = [];
  for (const def of defs) {
    if (!isEnemyInMode(def, mode)) continue;
    const state = world.enemies.find((candidate) => candidate.id === def.id);
    if (!state) continue;
    advanceEnemy(state, def, ticks);
    states.push(state);
  }
  return states;
}

/** Contact rect with the bottom-left origin authored level rects use. */
export function enemyRect(
  enemy: Pick<EnemyState, 'x' | 'y'>,
  width: number = ENEMY_WIDTH,
  height: number = ENEMY_HEIGHT,
): Rect {
  return {
    x: enemy.x - width / 2,
    y: enemy.y - height / 2,
    width,
    height,
  };
}

export function enemyOverlapsPlayer(
  enemy: Pick<EnemyState, 'x' | 'y'>,
  player: PlayerState,
): boolean {
  return overlaps(enemyRect(enemy), playerAabb(player));
}

export function playerTouchesEnemy(
  player: PlayerState,
  enemy: Pick<EnemyState, 'x' | 'y'>,
): boolean {
  return enemyOverlapsPlayer(enemy, player);
}

/**
 * First enemy touching the player, or null. Passing a mode scopes the hit to
 * the level's authored layer; without it every state counts as `both`.
 */
export function findEnemyHit(
  enemies: readonly EnemyState[],
  player: PlayerState,
  levelOrDefs?: EnemyLevel | readonly EnemyDef[],
  mode?: GameMode,
): EnemyState | null {
  for (const enemy of enemies) {
    if (!enemyOverlapsPlayer(enemy, player)) continue;
    if (mode !== undefined && !isEnemyStateInMode(enemy, levelOrDefs, mode)) {
      continue;
    }
    return enemy;
  }
  return null;
}

/**
 * Enemy contact is lethal only in its authored layer: a `day`/`night` body is
 * inert on the other layer, while `both`/unset bodies stay lethal in Day and
 * Night. Pass the level to enable the layer rule; without it every state
 * counts as `both`. Returns the killing enemy only on the transition into
 * death, so a tick loop emits `Died` once.
 */
export function killPlayerByEnemy(
  state: SimState,
  levelOrDefs?: EnemyLevel | readonly EnemyDef[],
): EnemyState | null {
  if (state.status !== 'playing') return null;
  const hit = findEnemyHit(
    state.world.enemies,
    state.persistent.player,
    levelOrDefs,
    state.mode,
  );
  if (!hit) return null;
  state.status = 'dead';
  state.persistent.deaths += 1;
  return hit;
}

/** Runtime mirror of the enemy contract for validators and JS probes. */
export const Enemy = {
  width: ENEMY_WIDTH,
  height: ENEMY_HEIGHT,
  ticksPerSecond: ENEMY_TICKS_PER_SECOND,
  defaultSpeed: DEFAULT_ENEMY_SPEED,
  speed: enemySpeedTilesPerSecond,
  pathLength: enemyPathLength,
  positionAt: sampleEnemyPosition,
  directionAt: enemyDirectionAt,
  pathTicksAt: enemyPathTicksAt,
  inMode: isEnemyInMode,
  stateInMode: isEnemyStateInMode,
  create: createEnemyState,
  createAll: createEnemyStates,
  step: stepEnemy,
  advance: advanceEnemy,
  retreat: (state: EnemyState, def: EnemyDef, ticks = 1): EnemyState =>
    advanceEnemy(state, def, -Math.abs(ticks)),
  update: updateEnemies,
  stepAll: updateEnemies,
  rect: enemyRect,
  overlaps: enemyOverlapsPlayer,
  touches: playerTouchesEnemy,
  hit: findEnemyHit,
  kill: killPlayerByEnemy,
} as const;

export const createEnemy = createEnemyState;
export const createInitialEnemies = createEnemyStates;
export const stepEnemyState = stepEnemy;
export const advanceEnemyState = advanceEnemy;
export const retreatEnemy = (state: EnemyState, def: EnemyDef, ticks = 1) =>
  advanceEnemy(state, def, -Math.abs(ticks));
export const updateEnemy = updateEnemies;
export const stepEnemies = updateEnemies;
export const moveEnemy = advanceEnemy;
export const sampleEnemy = sampleEnemyPosition;
export const getEnemyPosition = sampleEnemyPosition;
export const enemyPosition = sampleEnemyPosition;
export const enemyAabb = enemyRect;
export const enemyHit = findEnemyHit;
export const enemyHitsPlayer = findEnemyHit;
export const enemyCollision = enemyOverlapsPlayer;
export const enemyStateInMode = isEnemyStateInMode;
export const hitPlayerWithEnemy = killPlayerByEnemy;
export const applyEnemyHits = killPlayerByEnemy;
export { SIM_TICK_SECONDS as ENEMY_TICK_SECONDS };

export default Enemy;
