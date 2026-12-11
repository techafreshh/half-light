import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PROJECTILE_SPEED,
  PROJECTILE_HEIGHT,
  PROJECTILE_WIDTH,
  createInitialProjectiles,
  createProjectile,
  findProjectileHit,
  killPlayerByProjectile,
  normalizeDirection,
  projectileOverlapsPlayer,
  projectileRect,
  resolveEmitter,
  stepProjectiles,
} from '../src/entities/Projectile.ts';
import type { LevelDef } from '../src/levels/types.ts';
import { SIM_TICK_SECONDS } from '../src/sim/Player.ts';
import { Sim } from '../src/sim/Sim.ts';
import {
  createEmptyRewindableState,
  type PlayerState,
  type RewindableState,
} from '../src/sim/types.ts';

/** Wide flat proving ground so no bullet test depends on level geometry. */
function cannonLevel(emitterY: number): LevelDef {
  return {
    id: 'test-cannon',
    name: 'Test cannon',
    spawn: { x: -10, y: 0.5 },
    goal: { x: 20, y: 0.9 },
    solids: [{ x: -12, y: -1, width: 40, height: 1, mode: 'both' }],
    movers: [],
    crumbles: [],
    enemies: [],
    emitters: [
      {
        id: 'cannon-a',
        position: { x: 0, y: emitterY },
        direction: { x: 1, y: 0 },
        fireIntervalTicks: 60,
        projectileSpeed: 6,
      },
    ],
    sparks: [],
    checkpoints: [{ x: -10, y: 0.5 }],
  };
}

function groundPlayer(x: number): PlayerState {
  return {
    x,
    y: 0.5,
    vx: 0,
    vy: 0,
    grounded: true,
    facing: 1,
    coyoteTicks: 0,
    jumpBufferTicks: 0,
    swapCooldownTicks: 0,
  };
}

function bulletX(sim: Sim, id = 'cannon-a-shot-0'): number {
  const projectile = sim.state.world.projectiles.find(
    (candidate) => candidate.id === id,
  );
  assert.ok(projectile, `${id} is live`);
  return projectile.x;
}

test('the emitter fires its first round on tick 0 and one per interval', () => {
  const level = cannonLevel(3);
  const projectiles = createInitialProjectiles(level);
  assert.equal(projectiles.length, 1);
  assert.deepEqual(projectiles[0], {
    id: 'cannon-a-shot-0',
    x: 0,
    y: 3,
    vx: 6,
    vy: 0,
    active: true,
  });

  const sim = new Sim(level);
  assert.equal(sim.state.world.projectiles.length, 1);
  for (let tick = 0; tick < 30; tick += 1) sim.tick({});
  assert.equal(sim.state.world.projectiles.length, 1, 'no shot before 60 ticks');
  assert.ok(Math.abs(bulletX(sim) - 3) < 1e-9, '30 ticks at 6 tiles/s is 3 tiles');

  for (let tick = 0; tick < 30; tick += 1) sim.tick({});
  assert.equal(sim.state.world.projectiles.length, 2);
  assert.ok(Math.abs(bulletX(sim) - 6) < 1e-9);
  assert.ok(Math.abs(bulletX(sim, 'cannon-a-shot-1')) < 1e-9);
  const shot = sim.state.world.projectiles[1];
  assert.equal(shot.vx, 6);
  assert.equal(shot.vy, 0);
});

test('emitter direction is normalized and fallbacks keep a cannon live', () => {
  assert.deepEqual(normalizeDirection({ x: 0, y: 0 }), { x: 1, y: 0 });
  assert.deepEqual(normalizeDirection(undefined), { x: 1, y: 0 });
  const down = resolveEmitter({
    id: 'mortar',
    position: { x: 0, y: 0 },
    direction: { x: 0, y: -4 },
    fireIntervalTicks: 30,
    projectileSpeed: 3,
  });
  assert.equal(down.direction.x, 0);
  assert.equal(down.direction.y, -1);
  assert.equal(down.speed, 3);
  assert.equal(down.intervalTicks, 30);

  const bare = resolveEmitter({
    id: 'bare',
    position: { x: 0, y: 0 },
    direction: { x: 1, y: 0 },
    fireIntervalTicks: 0,
    projectileSpeed: 0,
  });
  assert.equal(bare.intervalTicks, 60);
  assert.equal(bare.speed, DEFAULT_PROJECTILE_SPEED);
});

test('Night retraces the exact bullet position recorded 30 Day ticks earlier', () => {
  const level = cannonLevel(3);
  const sim = new Sim(level);
  const recorded: number[] = [];
  for (let tick = 1; tick <= 60; tick += 1) {
    sim.tick({});
    recorded[tick] = bulletX(sim);
  }
  assert.ok(Math.abs(recorded[30] - 3) < 1e-9);

  sim.setMode('night');
  for (let tick = 0; tick < 30; tick += 1) sim.tick({});

  assert.equal(sim.mode, 'night');
  assert.equal(sim.rewindBuffer.cursorTick, 30, '30 Night steps back from tick 60');
  // 60 Day ticks recorded, then 30 Night steps back: the cursor lands on tick 30.
  assert.equal(sim.state.world.projectiles.length, 1);
  assert.ok(
    Math.abs(bulletX(sim) - recorded[30]) <= 1e-6,
    `Night tick 30 x ${bulletX(sim)} must equal recorded tick 30 x ${recorded[30]}`,
  );
  assert.equal(sim.state.world.projectiles[0].vx, 6, 'velocity is restored too');
});

test('stepProjectiles flies a bullet home when driven in Night mode', () => {
  const level = cannonLevel(3);
  const world: RewindableState = {
    ...createEmptyRewindableState(),
    projectiles: createInitialProjectiles(level),
  };
  const positions: number[] = [];
  for (let tick = 1; tick <= 60; tick += 1) {
    stepProjectiles(world, level, { mode: 'day', tick, dt: SIM_TICK_SECONDS });
    positions[tick] = world.projectiles[0].x;
  }

  const night = { ...world, projectiles: [...world.projectiles] };
  for (let tick = 0; tick < 30; tick += 1) {
    stepProjectiles(night, level, { mode: 'night', dt: SIM_TICK_SECONDS });
  }
  assert.ok(Math.abs(night.projectiles[0].x - positions[30]) <= 1e-6);
});

test('a bullet kills the player in Night and emits Died exactly once', () => {
  const sim = new Sim(cannonLevel(0.5));
  for (let tick = 0; tick < 30; tick += 1) sim.tick({});
  assert.equal(sim.state.status, 'playing');

  sim.setMode('night');
  // The first Night tick restores tick 29, where the bullet is at x = 2.9.
  sim.setPlayer({ x: 2.9, y: 0.5 });
  const events = sim.tick({});
  assert.deepEqual(events, ['Died']);
  assert.equal(sim.state.status, 'dead');
  assert.equal(sim.state.persistent.deaths, 1);

  for (let tick = 0; tick < 5; tick += 1) {
    const after = sim.tick({});
    assert.equal(after.includes('Died'), false, 'death fires on the transition');
  }
  assert.equal(sim.state.persistent.deaths, 1);
});

test('a bullet is equally lethal in Day', () => {
  const sim = new Sim(cannonLevel(0.5));
  for (let tick = 0; tick < 29; tick += 1) sim.tick({});
  // After tick 29 the bullet is at 2.900000000000001, still inside the
  // player's hitbox once the next tick advances it to 3.0.
  sim.setPlayer({ x: 3, y: 0.5 });
  assert.ok(sim.tick({}).includes('Died'));
  assert.equal(sim.state.status, 'dead');
});

test('collision helpers ignore inactive bullets and use the renderer hitbox', () => {
  const level = cannonLevel(3);
  const bullet = createProjectile(level.emitters[0]);
  const player = groundPlayer(0);
  assert.equal(projectileOverlapsPlayer(bullet, player), false);

  player.y = 3;
  assert.equal(projectileOverlapsPlayer(bullet, player), true);
  assert.deepEqual(projectileRect(bullet), {
    x: -PROJECTILE_WIDTH / 2,
    y: 3 - PROJECTILE_HEIGHT / 2,
    width: PROJECTILE_WIDTH,
    height: PROJECTILE_HEIGHT,
  });

  bullet.active = false;
  assert.equal(projectileOverlapsPlayer(bullet, player), false);
  assert.equal(findProjectileHit([bullet], player), null);
});

test('resuming Day from Night replays the same cannon timeline', () => {
  const level = cannonLevel(3);
  const sim = new Sim(level);
  for (let tick = 0; tick < 60; tick += 1) sim.tick({});
  sim.setMode('night');
  for (let tick = 0; tick < 30; tick += 1) sim.tick({});

  sim.setMode('day');
  for (let tick = 0; tick < 30; tick += 1) sim.tick({});

  assert.equal(sim.rewindBuffer.headTick, 60);
  assert.equal(sim.state.world.projectiles.length, 2);
  assert.ok(Math.abs(bulletX(sim) - 6) < 1e-9, 'the restored bullet continues');
  assert.ok(
    Math.abs(bulletX(sim, 'cannon-a-shot-1')) < 1e-9,
    'the tick-60 round is re-fired at the same point in the branch',
  );
});

test('killPlayerByProjectile is a no-op outside the playing state', () => {
  const sim = new Sim(cannonLevel(0.5));
  sim.setPlayer({ x: 0, y: 0.5 });
  sim.state.status = 'complete';
  const before = sim.state.persistent.deaths;
  assert.equal(killPlayerByProjectile(sim.state), null);
  assert.equal(sim.state.persistent.deaths, before);
});
