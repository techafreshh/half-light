import type {
  ChaserState,
  CrumbleState,
  EnemyState,
  GameMode,
  MoverState,
  PlayerState,
  ProjectileState,
  SimState,
} from '../sim/types';

/**
 * A level entity only exists in the layer its definition names: `both` (or
 * no mode, the default) draws in Day and Night, `day`/`night` only there.
 */
export function isEntityVisibleInMode(
  defMode: string | undefined | null,
  current: GameMode,
): boolean {
  return !defMode || defMode === 'both' || defMode === current;
}

function finiteOr(value: unknown, fallback: number): number {
  return Number.isFinite(value) ? (value as number) : fallback;
}

/**
 * Renderers read SimState but must never crash on a partial one: probes and
 * tools may hand-build a minimal state (player only, no world arrays, NaN
 * velocities). Missing pieces are filled with safe defaults in place so a
 * hand-built state renders instead of throwing a console error; values the
 * caller supplied are preserved untouched. An absent/invalid mode falls
 * back to `fallbackMode` (the renderer's current mode on the render path),
 * so a modeless state cannot flip the palette by accident.
 */
export function normalizeSimState(
  state: SimState | null | undefined,
  fallbackMode: GameMode = 'day',
): SimState {
  const target = (state ?? ({} as SimState)) as SimState;
  if (target.mode !== 'day' && target.mode !== 'night') {
    target.mode = fallbackMode;
  }
  if (!Number.isFinite(target.tick)) target.tick = 0;
  if (!target.status) target.status = 'playing';

  const persistent = (target.persistent ??= {} as SimState['persistent']);
  const player: PlayerState = (persistent.player ??= {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    grounded: false,
    facing: 1,
    coyoteTicks: 0,
    jumpBufferTicks: 0,
    swapCooldownTicks: 0,
  });
  player.x = finiteOr(player.x, 0);
  player.y = finiteOr(player.y, 0);
  player.vx = finiteOr(player.vx, 0);
  player.vy = finiteOr(player.vy, 0);
  player.grounded = Boolean(player.grounded);
  player.facing = player.facing === -1 ? -1 : 1;
  player.coyoteTicks = finiteOr(player.coyoteTicks, 0);
  player.jumpBufferTicks = finiteOr(player.jumpBufferTicks, 0);
  player.swapCooldownTicks = finiteOr(player.swapCooldownTicks, 0);
  if (!Array.isArray(persistent.collectedSparks)) persistent.collectedSparks = [];
  if (!Array.isArray(persistent.openedDoors)) persistent.openedDoors = [];
  if (!Array.isArray(persistent.activatedCheckpoints)) {
    persistent.activatedCheckpoints = [];
  }
  persistent.deaths = finiteOr(persistent.deaths, 0);
  persistent.timerTicks = finiteOr(persistent.timerTicks, 0);
  // The finale chaser is optional and persistent; a hand-built state may
  // omit it entirely, in which case the renderer simply draws no shape.
  const chaser = persistent.chaser as ChaserState | null | undefined;
  if (chaser && typeof chaser === 'object') {
    chaser.id = String(chaser.id ?? '');
    chaser.x = finiteOr(chaser.x, 0);
    chaser.y = finiteOr(chaser.y, 0);
    chaser.direction = chaser.direction === -1 ? -1 : 1;
    chaser.ticks = Math.max(0, finiteOr(chaser.ticks, 0));
  } else if (chaser !== undefined && chaser !== null) {
    persistent.chaser = null;
  }

  const world = (target.world ??= {
    movers: [],
    crumbles: [],
    enemies: [],
    projectiles: [],
  });
  const clean = <T extends object>(list: unknown): T[] =>
    Array.isArray(list)
      ? list.filter((entry): entry is T =>
          typeof entry === 'object' && entry !== null)
      : [];
  world.movers = clean<MoverState>(world.movers);
  for (const mover of world.movers) {
    mover.id = String(mover.id ?? '');
    mover.x = finiteOr(mover.x, 0);
    mover.y = finiteOr(mover.y, 0);
  }
  world.crumbles = clean<CrumbleState>(world.crumbles);
  for (const crumble of world.crumbles) {
    crumble.id = String(crumble.id ?? '');
    crumble.integrity = finiteOr(crumble.integrity, 1);
    crumble.collapsed = Boolean(crumble.collapsed);
    crumble.triggered = Boolean(crumble.triggered);
    crumble.elapsedTicks = Math.max(0, finiteOr(crumble.elapsedTicks, 0));
    crumble.goneTicks = Math.max(0, finiteOr(crumble.goneTicks, 0));
  }
  world.enemies = clean<EnemyState>(world.enemies);
  for (const enemy of world.enemies) {
    enemy.id = String(enemy.id ?? '');
    enemy.x = finiteOr(enemy.x, 0);
    enemy.y = finiteOr(enemy.y, 0);
    enemy.direction = enemy.direction === -1 ? -1 : 1;
  }
  world.projectiles = clean<ProjectileState>(world.projectiles);
  for (const projectile of world.projectiles) {
    projectile.id = String(projectile.id ?? '');
    projectile.x = finiteOr(projectile.x, 0);
    projectile.y = finiteOr(projectile.y, 0);
    projectile.vx = finiteOr(projectile.vx, 0);
    projectile.vy = finiteOr(projectile.vy, 0);
    projectile.active = projectile.active !== false;
  }
  return target;
}
