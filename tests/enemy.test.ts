import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ENEMY_SPEED,
  ENEMY_HEIGHT,
  ENEMY_WIDTH,
  advanceEnemy,
  createEnemyState,
  createEnemyStates,
  enemyDirectionAt,
  enemyOverlapsPlayer,
  enemyPathLength,
  enemyPathTicksAt,
  enemyRect,
  findEnemyHit,
  isEnemyInMode,
  killPlayerByEnemy,
  sampleEnemyPosition,
  stepEnemy,
  updateEnemies,
} from '../src/entities/Enemy.ts';
import {
  LEVEL_04_STALKER,
  getLevelDef,
  level04Stalker,
  level4Stalker,
} from '../src/levels/index.ts';
import type { EnemyDef } from '../src/levels/types.ts';
import { isLevelDef } from '../src/levels/types.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import { Sim } from '../src/sim/Sim.ts';
import {
  createEmptyRewindableState,
  createInitialPlayerState,
  createInitialSimState,
} from '../src/sim/types.ts';

/** Bent path: proves the retrace follows the authored polyline, not a line. */
const bentStalker: EnemyDef = {
  id: 'bent',
  path: [
    { x: 0, y: 0.5 },
    { x: 3, y: 0.5 },
    { x: 3, y: 3.5 },
    { x: 8, y: 3.5 },
  ],
  speedTilesPerSecond: 1.6,
};

function positionOf(enemy: { x: number; y: number }): { x: number; y: number } {
  return { x: enemy.x, y: enemy.y };
}

/** Ground player whose centre sits exactly on an enemy centre. */
function playerOn(enemy: { x: number; y: number }) {
  return createInitialPlayerState({
    x: enemy.x,
    y: enemy.y,
    grounded: true,
  });
}

test('enemy positions are a pure function of the fixed tick clock', () => {
  const state = createEnemyState(bentStalker);
  assert.deepEqual(positionOf(state), { x: 0, y: 0.5 });
  assert.equal(state.pathTicks, 0);

  const recorded: { x: number; y: number }[] = [positionOf(state)];
  for (let tick = 1; tick <= 120; tick += 1) {
    stepEnemy(state, bentStalker, 'day');
    assert.equal(state.pathTicks, tick);
    recorded[tick] = positionOf(state);
  }

  // Acceptance: Day ticks 0-120 recorded, Night retreats 60, position equals
  // the tick-60 recording exactly (no tolerance).
  for (let tick = 0; tick < 60; tick += 1) {
    stepEnemy(state, bentStalker, 'night');
  }
  assert.equal(state.pathTicks, 60);
  assert.deepEqual(positionOf(state), recorded[60]);

  // Replaying the same 60 ticks forward retraces the same recording exactly.
  for (let tick = 0; tick < 60; tick += 1) {
    stepEnemy(state, bentStalker, 'day');
    assert.deepEqual(positionOf(state), recorded[60 + tick + 1]);
  }
  assert.deepEqual(positionOf(state), recorded[120]);
});

test('a negative tick step is the exact Night retreat', () => {
  const state = createEnemyState(bentStalker);
  for (let tick = 0; tick < 40; tick += 1) advanceEnemy(state, bentStalker, 1);
  const at40 = positionOf(state);
  advanceEnemy(state, bentStalker, 20);
  advanceEnemy(state, bentStalker, -20);
  assert.equal(state.pathTicks, 40);
  assert.deepEqual(positionOf(state), at40);
  advanceEnemy(state, bentStalker, -100);
  assert.equal(state.pathTicks, 0, 'the path start is the floor of history');
  assert.deepEqual(positionOf(state), { x: 0, y: 0.5 });
});

test('hand-built states project their position back onto the path', () => {
  const sampled = sampleEnemyPosition(bentStalker, 30);
  const inferred = enemyPathTicksAt(
    bentStalker,
    sampled.x,
    sampled.y,
    enemyDirectionAt(bentStalker, 30),
  );
  assert.ok(Math.abs(inferred - 30) < 1e-6);
  const state = createEnemyState(bentStalker);
  state.pathTicks = undefined;
  state.x = sampled.x;
  state.y = sampled.y;
  state.direction = enemyDirectionAt(bentStalker, 30);
  stepEnemy(state, bentStalker, 'day');
  assert.deepEqual(positionOf(state), sampleEnemyPosition(bentStalker, 31));
});

test('updateEnemies advances in Day and retraces in Night', () => {
  const world = {
    ...createEmptyRewindableState(),
    enemies: createEnemyStates([bentStalker]),
  };
  const recorded: { x: number; y: number }[] = [positionOf(world.enemies[0])];
  for (let tick = 1; tick <= 40; tick += 1) {
    updateEnemies(world, [bentStalker], 'day');
    recorded[tick] = positionOf(world.enemies[0]);
  }
  assert.deepEqual(positionOf(world.enemies[0]), recorded[40]);
  for (let tick = 0; tick < 20; tick += 1) {
    updateEnemies(world, [bentStalker], 'night');
  }
  assert.equal(world.enemies[0].pathTicks, 20);
  assert.deepEqual(positionOf(world.enemies[0]), recorded[20]);
});

test('Sim records enemy frames and Night restores tick 60 exactly', () => {
  const sim = new Sim(level04Stalker);
  const recorded: { x: number; y: number }[] = [];
  for (let tick = 0; tick < 120; tick += 1) {
    recorded.push(positionOf(sim.state.world.enemies[0]));
    sim.tick({});
  }

  const frame60 = sim.rewindBuffer.readAt(60);
  sim.rewindBuffer.readAt(120);
  sim.setMode('night');
  for (let tick = 0; tick < 60; tick += 1) sim.tick({});

  assert.equal(sim.rewindBuffer.cursorTick, 60);
  assert.deepEqual(sim.state.world.enemies[0], frame60.enemies[0]);
  assert.deepEqual(positionOf(sim.state.world.enemies[0]), recorded[60]);
  assert.equal(sim.state.world.enemies[0].pathTicks, 60);
});

test('enemy contact kills in Day and in Night', () => {
  const day = new Sim(level04Stalker);
  day.tick({});
  const dayEnemy = day.state.world.enemies[0];
  day.setPlayer({ x: dayEnemy.x, y: dayEnemy.y, vx: 0, vy: 0 });
  const dayEvents = day.tick({});
  assert.ok(dayEvents.includes('Died'));
  assert.equal(day.state.status, 'dead');
  assert.equal(day.state.persistent.deaths, 1);

  const night = new Sim(level04Stalker);
  for (let tick = 0; tick < 30; tick += 1) night.tick({});
  night.setMode('night');
  night.tick({});
  const nightEnemy = night.state.world.enemies[0];
  night.setPlayer({ x: nightEnemy.x, y: nightEnemy.y, vx: 0, vy: 0 });
  const nightEvents = night.tick({});
  assert.ok(nightEvents.includes('Died'));
  assert.equal(night.state.status, 'dead');
  assert.equal(night.state.persistent.deaths, 1);
  // Death is a transition: a corpse in the Night path does not emit again.
  assert.equal(night.tick({}).includes('Died'), false);
});

test('enemy AABB matches the lethal box and direct kill helper', () => {
  const def = level04Stalker.enemies[0];
  const enemy = createEnemyState(def);
  assert.deepEqual(enemyRect(enemy), {
    x: enemy.x - ENEMY_WIDTH / 2,
    y: enemy.y - ENEMY_HEIGHT / 2,
    width: ENEMY_WIDTH,
    height: ENEMY_HEIGHT,
  });
  const player = playerOn(enemy);
  assert.equal(enemyOverlapsPlayer(enemy, player), true);
  assert.equal(findEnemyHit([enemy], player), enemy);
  assert.equal(
    enemyOverlapsPlayer(enemy, createInitialPlayerState({ x: 40, y: 0.5 })),
    false,
  );

  const state = createInitialSimState();
  state.world.enemies = [enemy];
  state.persistent.player = player;
  assert.equal(killPlayerByEnemy(state), enemy);
  assert.equal(state.status, 'dead');
  assert.equal(state.persistent.deaths, 1);
  assert.equal(killPlayerByEnemy(state), null, 'death is a transition');
});

test('enemy mode, speed and path fallbacks keep the stalker usable', () => {
  const def = level04Stalker.enemies[0];
  assert.equal(isEnemyInMode({ mode: 'night' }, 'night'), true);
  assert.equal(isEnemyInMode({ mode: 'night' }, 'day'), false);
  assert.equal(isEnemyInMode(def, 'day'), true);
  assert.equal(sampleEnemyPosition({ path: [], speedTilesPerSecond: 1 }, 5).x, 0);
  assert.equal(
    enemyPathLength({ path: [{ x: 1, y: 1 }] }),
    0,
  );
  const single: EnemyDef = {
    id: 'single',
    path: [{ x: 2, y: 2 }],
    speedTilesPerSecond: 0,
  };
  const invalid = createEnemyState(single);
  assert.deepEqual(positionOf(invalid), { x: 2, y: 2 });
  advanceEnemy(invalid, single, 10);
  assert.deepEqual(positionOf(invalid), { x: 2, y: 2 });
  assert.equal(DEFAULT_ENEMY_SPEED > 0, true);
});

test('Level 4 authors the stalker and registers it as level 4', () => {
  assert.equal(isLevelDef(level04Stalker), true);
  assert.equal(level04Stalker.id, 'level-04-the-stalker');
  assert.equal(level04Stalker.name, 'The stalker');
  assert.equal(level4Stalker, level04Stalker);
  assert.equal(LEVEL_04_STALKER, level04Stalker);
  assert.equal(getLevelDef(4), level04Stalker);
  assert.equal(level04Stalker.sparks.length, 3);
  assert.ok(level04Stalker.checkpoints.length >= 1);
  assert.ok(level04Stalker.spawn.x < level04Stalker.goal.x);
  assert.equal(level04Stalker.enemies.length, 1);
  const stalker = level04Stalker.enemies[0];
  assert.equal(stalker.id, 'stalker-a');
  assert.ok(stalker.path.length >= 2);
  assert.ok(enemyPathLength(stalker) > 0);
  assert.ok(stalker.speedTilesPerSecond > 0);
  assert.equal(
    level04Stalker.solids.some((solid) => solid.mode === 'day'),
    true,
    'Day needs an overhang the jump cannot clear',
  );
});

/** Record a winning Level 4 tape: run right and swap to Night once. */
function recordStalkerTape(swapTick = 60): InputFrame[] {
  const sim = new Sim(level04Stalker);
  const tape: InputFrame[] = [];
  for (let tick = 0; tick < 900; tick += 1) {
    const frame: InputFrame = {
      move: 1,
      jumpPressed: false,
      jumpHeld: false,
      swapPressed: tick === swapTick,
    };
    tape.push(frame);
    if (sim.tick(frame).includes('GoalReached')) return tape;
  }
  return tape;
}

test('a scripted Level 4 tape slips behind the stalker and reaches the goal', () => {
  const tape = recordStalkerTape();
  assert.ok(tape.length > 60 && tape.length < 900);
  assert.equal(tape.filter((frame) => frame.swapPressed).length, 1);

  // Replay headlessly on a fresh Sim: a tape is a complete input recording.
  const sim = new Sim(level04Stalker);
  let reached = false;
  let sawNight = false;
  for (const frame of tape) {
    const events = sim.tick(frame);
    if (sim.mode === 'night') sawNight = true;
    if (events.includes('Died')) assert.fail('the recorded stalker tape died');
    if (events.includes('GoalReached')) {
      reached = true;
      break;
    }
  }
  assert.equal(reached, true);
  assert.equal(sawNight, true);
  assert.equal(sim.state.persistent.deaths, 0);
  assert.equal(sim.state.status, 'complete');
});

test('a Day-only Level 4 run cannot pass the stalker', () => {
  const sim = new Sim(level04Stalker);
  let reached = false;
  for (let tick = 0; tick < 900; tick += 1) {
    // Jumping under Day's overhang cannot lift the player over the body.
    const frame: InputFrame = {
      move: 1,
      jumpPressed: tick % 20 === 0,
      jumpHeld: tick % 20 < 10,
      swapPressed: false,
    };
    if (sim.tick(frame).includes('GoalReached')) {
      reached = true;
      break;
    }
  }
  assert.equal(reached, false);
  assert.ok(sim.state.persistent.deaths >= 1, 'the stalker is still lethal');
  assert.equal(sim.mode, 'day');
  assert.notEqual(sim.state.world.enemies.length, 0);
});
