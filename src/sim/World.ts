import {
  levelAssistCheckpoint,
  type LevelDef,
  type LevelMode,
  type SolidDef,
  type Vec2,
} from '../levels/types.ts';
import { createMoverStates, moverRect } from '../entities/Mover.ts';
import type { GameMode, MoverState, PlayerState } from './types.ts';

/**
 * Player collision box in tile units. The sim's `PlayerState.x/y` is the centre
 * of this box; level rects keep their bottom-left `x/y` convention.
 */
export const PLAYER_WIDTH = 0.7;
export const PLAYER_HEIGHT = 1;

/** Collision box with a bottom-left origin, matching authored level rects. */
export interface Aabb {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CollisionResult {
  hitX: boolean;
  hitY: boolean;
  grounded: boolean;
  ceiling: boolean;
}

export type LevelInput =
  | Partial<LevelDef>
  | readonly SolidDef[]
  | World
  | null
  | undefined;

export interface FlatLevelOptions {
  id?: string;
  name?: string;
  /** Total ground width in tiles, centred on x = 0. */
  width?: number;
  /** Top surface of the flat ground. */
  groundTop?: number;
  groundThickness?: number;
  spawn?: Vec2;
  goal?: Vec2;
  mode?: LevelMode;
}

const DEFAULT_GROUND_WIDTH = 200;
const GROUND_PROBE = 0.02;
const EPSILON = 1e-9;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * How many equal substeps a travel delta needs to keep every step shorter than
 * half the body's dimension on that axis. Such a step is always smaller than
 * the body plus any positive solid thickness, so it must overlap a solid it
 * crosses instead of jumping clean over it. A non-positive dimension falls back
 * to one step, matching the unresolvable-body behaviour of `overlaps`.
 */
function substepCount(delta: number, dimension: number): number {
  if (delta === 0) return 0;
  const maxStep =
    Number.isFinite(dimension) && dimension > 0
      ? dimension / 2
      : Math.abs(delta);
  // The EPSILON fudge keeps a delta that sits exactly on the threshold (the
  // 0.5-tile terminal fall equals PLAYER_HEIGHT / 2) at a single step.
  return Math.max(1, Math.ceil(Math.abs(delta) / maxStep - EPSILON));
}

function normalizeSolid(solid: SolidDef): SolidDef | null {
  const width = finite(solid.width, 0);
  const height = finite(solid.height, 0);
  if (width <= 0 || height <= 0) return null;
  const mode = solid.mode;
  return {
    x: finite(solid.x, 0),
    y: finite(solid.y, 0),
    width,
    height,
    ...(mode === 'day' || mode === 'night' || mode === 'both'
      ? { mode }
      : {}),
  };
}

function defaultSpawn(solids: SolidDef[]): Vec2 {
  let top = -Infinity;
  for (const solid of solids) {
    const spansOrigin = solid.x <= 0 && solid.x + solid.width >= 0;
    if (spansOrigin) top = Math.max(top, solid.y + solid.height);
  }
  if (!Number.isFinite(top)) return { x: 0, y: PLAYER_HEIGHT / 2 };
  return { x: 0, y: top + PLAYER_HEIGHT / 2 };
}

/**
 * Fill in omitted level fields so authored modules, partial test fixtures and
 * the constructor-less sim all produce the same complete LevelDef.
 */
export function normalizeLevel(level?: Partial<LevelDef> | null): LevelDef {
  const input = level ?? {};
  const solids = Array.isArray(input.solids)
    ? input.solids
        .map((solid) => normalizeSolid(solid))
        .filter((solid): solid is SolidDef => solid !== null)
    : [];
  const spawn =
    input.spawn && Number.isFinite(input.spawn.x) && Number.isFinite(input.spawn.y)
      ? { x: input.spawn.x, y: input.spawn.y }
      : defaultSpawn(solids);
  const goal =
    input.goal && Number.isFinite(input.goal.x) && Number.isFinite(input.goal.y)
      ? { x: input.goal.x, y: input.goal.y }
      : { x: spawn.x + 10, y: spawn.y };
  const assistCheckpoint = levelAssistCheckpoint(input);

  return {
    id: typeof input.id === 'string' ? input.id : 'sim-level',
    name: typeof input.name === 'string' ? input.name : 'Sim level',
    spawn,
    goal,
    solids,
    movers: Array.isArray(input.movers) ? [...input.movers] : [],
    crumbles: Array.isArray(input.crumbles) ? [...input.crumbles] : [],
    enemies: Array.isArray(input.enemies) ? [...input.enemies] : [],
    emitters: Array.isArray(input.emitters) ? [...input.emitters] : [],
    sparks: Array.isArray(input.sparks) ? [...input.sparks] : [],
    checkpoints: Array.isArray(input.checkpoints) ? [...input.checkpoints] : [],
    ...(assistCheckpoint ? { assistCheckpoint } : {}),
    ...(input.chaser ? { chaser: input.chaser } : {}),
    ...(Array.isArray(input.hazards) ? { hazards: [...input.hazards] } : {}),
    ...(Array.isArray(input.spikes) ? { spikes: [...input.spikes] } : {}),
    ...(input.hints ? { hints: [...input.hints] } : {}),
    ...(input.narrativeAfter ? { narrativeAfter: input.narrativeAfter } : {}),
  };
}

/** Default headless proving ground: a wide flat floor with room to run. */
export function createFlatLevel(options: FlatLevelOptions = {}): LevelDef {
  const width = Math.max(1, options.width ?? DEFAULT_GROUND_WIDTH);
  const groundTop = options.groundTop ?? 0;
  const groundThickness = Math.max(0.01, options.groundThickness ?? 1);
  const mode = options.mode ?? 'both';
  return normalizeLevel({
    id: options.id ?? 'sim-flat',
    name: options.name ?? 'Sim flat',
    spawn: options.spawn ?? { x: 0, y: groundTop + PLAYER_HEIGHT / 2 },
    goal: options.goal ?? { x: width / 2 - 2, y: groundTop + PLAYER_HEIGHT / 2 },
    solids: [
      {
        x: -width / 2,
        y: groundTop - groundThickness,
        width,
        height: groundThickness,
        mode,
      },
    ],
  });
}

export function createWorld(level?: LevelInput): World {
  return new World(level);
}

export function playerAabb(player: PlayerState): Aabb {
  return {
    x: player.x - PLAYER_WIDTH / 2,
    y: player.y - PLAYER_HEIGHT / 2,
    width: PLAYER_WIDTH,
    height: PLAYER_HEIGHT,
  };
}

export function overlaps(a: Aabb, b: Aabb): boolean {
  return (
    a.x + EPSILON < b.x + b.width &&
    a.x + a.width > b.x + EPSILON &&
    a.y + EPSILON < b.y + b.height &&
    a.y + a.height > b.y + EPSILON
  );
}

/**
 * Static geometry plus axis-separated AABB movement. Rewindable movers plug
 * their current rects into `activeSolids` each tick, and entity-owned dynamic
 * solids such as crumbles contribute the rects the sim refreshes, so collision
 * follows the restored Night state instead of the definition's starting rect.
 */
export class World {
  readonly level: LevelDef;
  /** Runtime mover positions; Sim keeps this in step with `state.world.movers`. */
  movers: MoverState[];

  private dynamicSolidsValue: SolidDef[] = [];

  constructor(level?: LevelInput) {
    const source = level instanceof World ? level : null;
    if (source) {
      this.level = normalizeLevel(source.level);
    } else if (Array.isArray(level)) {
      this.level = normalizeLevel({ solids: [...level] });
    } else if (level) {
      this.level = normalizeLevel(level as Partial<LevelDef>);
    } else {
      this.level = createFlatLevel();
    }
    // A World clone keeps the source's live mover cycle and entity-owned
    // solids so collision matches the current frame instead of snapping back
    // to the authored defs. Copy each entry so the two worlds advance
    // independently. A bare World starts crumbles intact; Sim refreshes these
    // rects from snapshot state on every tick.
    this.movers = source
      ? source.movers.map((mover) => ({ ...mover }))
      : createMoverStates(this.level.movers);
    this.dynamicSolidsValue = source
      ? source.dynamicSolidsValue.map((solid) => ({ ...solid }))
      : this.intactCrumbleSolids();
  }

  private intactCrumbleSolids(): SolidDef[] {
    return this.level.crumbles.map((def) => ({
      x: finite(def.rect?.x, 0),
      y: finite(def.rect?.y, 0),
      width: finite(def.rect?.width, 0),
      height: finite(def.rect?.height, 0),
      mode: def.mode ?? 'both',
    }));
  }

  get solids(): SolidDef[] {
    return this.level.solids;
  }

  /** Entity-owned solids (crumbles) the sim refreshes every tick. */
  get dynamicSolids(): SolidDef[] {
    return this.dynamicSolidsValue;
  }

  setDynamicSolids(solids: readonly SolidDef[]): void {
    this.dynamicSolidsValue = solids.map((solid) => ({ ...solid }));
  }

  isActive(solid: Pick<SolidDef, 'mode'>, mode: GameMode): boolean {
    const solidMode = solid.mode ?? 'both';
    return solidMode === 'both' || solidMode === mode;
  }

  /** Reset movers to level-start phase; used when a level or run restarts. */
  resetMovers(): MoverState[] {
    this.movers = createMoverStates(this.level.movers);
    return this.movers;
  }

  /** Reset crumble solids to their intact level-start rects. */
  resetCrumbles(): SolidDef[] {
    this.dynamicSolidsValue = this.intactCrumbleSolids();
    return this.dynamicSolidsValue;
  }

  activeSolids(mode: GameMode = 'day'): SolidDef[] {
    const solids = this.level.solids.filter((solid) =>
      this.isActive(solid, mode),
    );
    for (const def of this.level.movers) {
      if (!this.isActive(def, mode)) continue;
      const state = this.movers.find((mover) => mover.id === def.id);
      if (!state) continue;
      solids.push({ ...moverRect(def, state), mode: def.mode ?? 'both' });
    }
    for (const solid of this.dynamicSolidsValue) {
      if (this.isActive(solid, mode)) solids.push(solid);
    }
    return solids;
  }

  getSolids(mode: GameMode = 'day'): SolidDef[] {
    return this.activeSolids(mode);
  }

  solidAt(x: number, y: number, mode: GameMode = 'day'): boolean {
    return this.activeSolids(mode).some(
      (solid) =>
        x >= solid.x &&
        x <= solid.x + solid.width &&
        y >= solid.y &&
        y <= solid.y + solid.height,
    );
  }

  collides(rect: Aabb, mode: GameMode = 'day'): boolean {
    return this.activeSolids(mode).some((solid) => overlaps(rect, solid));
  }

  overlaps(rect: Aabb, mode: GameMode = 'day'): boolean {
    return this.collides(rect, mode);
  }

  isGrounded(
    player: PlayerState,
    mode: GameMode = 'day',
    probe = GROUND_PROBE,
  ): boolean {
    const box = playerAabb(player);
    box.y -= Math.max(0, probe);
    return this.collides(box, mode);
  }

  /** Depenetrate a spawned player upward, then establish the grounded flag. */
  settlePlayer(player: PlayerState, mode: GameMode = 'day'): void {
    const box = playerAabb(player);
    let top = -Infinity;
    for (const solid of this.activeSolids(mode)) {
      if (!overlaps(box, solid)) continue;
      const solidMiddle = solid.y + solid.height / 2;
      if (player.y >= solidMiddle) top = Math.max(top, solid.y + solid.height);
    }
    if (Number.isFinite(top)) player.y = top + PLAYER_HEIGHT / 2;
    player.grounded = this.isGrounded(player, mode);
    if (player.grounded && player.vy < 0) player.vy = 0;
  }

  /**
   * Resolve horizontal movement first, then vertical. Separating the axes stops
   * a diagonal move from clipping through inside corners at high speed.
   * A large delta is substepped per axis to at most half the body's dimension
   * per step, so a hand-set velocity cannot cross a thin solid in one jump.
   * Normal-play deltas stay a single step and take exactly the plain path.
   */
  moveAabb(
    body: Aabb,
    deltaX: number,
    deltaY: number,
    mode: GameMode = 'day',
  ): CollisionResult {
    const solids = this.activeSolids(mode);
    let hitX = false;
    let hitY = false;
    let grounded = false;
    let ceiling = false;
    // A non-finite delta would corrupt the body, and an infinite one would
    // never exhaust its substeps; treat it as no travel, the same way every
    // other sim input is sanitised.
    const stepX = finite(deltaX, 0);
    const stepY = finite(deltaY, 0);

    const stepsX = substepCount(stepX, body.width);
    if (stepsX > 0) {
      const subStepX = stepX / stepsX;
      for (let step = 0; step < stepsX; step += 1) {
        body.x += subStepX;
        for (const solid of solids) {
          if (!overlaps(body, solid)) continue;
          hitX = true;
          if (stepX > 0) body.x = Math.min(body.x, solid.x - body.width);
          else body.x = Math.max(body.x, solid.x + solid.width);
        }
      }
    }

    const stepsY = substepCount(stepY, body.height);
    if (stepsY > 0) {
      const subStepY = stepY / stepsY;
      for (let step = 0; step < stepsY; step += 1) {
        body.y += subStepY;
        // Flags accumulate across substeps: once a substep lands or hits the
        // ceiling, the remaining ones re-snap to the same face.
        if (stepY < 0) {
          let landingTop = -Infinity;
          for (const solid of solids) {
            if (!overlaps(body, solid)) continue;
            landingTop = Math.max(landingTop, solid.y + solid.height);
          }
          if (Number.isFinite(landingTop)) {
            body.y = landingTop;
            hitY = true;
            grounded = true;
          }
        } else {
          let ceilingBottom = Infinity;
          for (const solid of solids) {
            if (!overlaps(body, solid)) continue;
            ceilingBottom = Math.min(ceilingBottom, solid.y);
          }
          if (Number.isFinite(ceilingBottom)) {
            body.y = ceilingBottom - body.height;
            hitY = true;
            ceiling = true;
          }
        }
      }
    }

    return { hitX, hitY, grounded, ceiling };
  }

  movePlayer(
    player: PlayerState,
    deltaX: number,
    deltaY: number,
    mode: GameMode = 'day',
  ): CollisionResult {
    const box = playerAabb(player);
    // A caller may place the player sunk into the floor (e.g. a bottom-left
    // spawn convention). Lift out upward first, otherwise the horizontal
    // pass would read the overlap as a wall and eject the player sideways.
    const centreY = box.y + box.height / 2;
    for (const solid of this.activeSolids(mode)) {
      if (!overlaps(box, solid)) continue;
      if (centreY >= solid.y + solid.height / 2) {
        box.y = Math.max(box.y, solid.y + solid.height);
      }
    }
    const result = this.moveAabb(box, deltaX, deltaY, mode);
    player.x = box.x + PLAYER_WIDTH / 2;
    player.y = box.y + PLAYER_HEIGHT / 2;
    return result;
  }
}

export default World;
