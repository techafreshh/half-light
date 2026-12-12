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
  isEnemyStateInMode,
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
import type { EnemyDef, LevelDef } from '../src/levels/types.ts';
import { isLevelDef } from '../src/levels/types.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import { isEntityVisibleInMode } from '../src/render/normalize.ts';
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

function enemyTestLevel(overrides: Partial<LevelDef> = {}): LevelDef {
  return {
    id: 'enemy-mode-test',
    name: 'Enemy mode test',
    spawn: { x: 0, y: 0.5 },
    goal: { x: 60, y: 0.5 },
    solids: [{ x: -20, y: -1, width: 120, height: 1, mode: 'both' }],
    movers: [],
    crumbles: [],
    enemies: [],
    emitters: [],
    sparks: [],
    checkpoints: [],
    ...overrides,
  };
}

function guard(mode?: EnemyDef['mode']): EnemyDef {
  return {
    id: 'guard',
    path: [
      { x: 2, y: 0.5 },
      { x: 6, y: 0.5 },
    ],
    speedTilesPerSecond: 1,
    ...(mode ? { mode } : {}),
  };
}

/** Put the player's centre on the enemy, grounded on the fixture floor. */
function placePlayerOn(sim: Sim): void {
  const enemy = sim.state.world.enemies[0];
  sim.setPlayer({ x: enemy.x, y: enemy.y, vx: 0, vy: 0, grounded: true });
}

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

test('a night-only enemy is not lethal in Day', () => {
  const level = enemyTestLevel({ enemies: [guard('night')] });
  const sim = new Sim(level);
  placePlayerOn(sim);
  const events = sim.tick({});
  assert.equal(events.includes('Died'), false);
  assert.equal(sim.state.status, 'playing');
  assert.equal(sim.state.persistent.deaths, 0);
  // The pass is not a drift artefact: the body still overlaps the player.
  assert.equal(
    enemyOverlapsPlayer(
      sim.state.world.enemies[0],
      sim.state.persistent.player,
    ),
    true,
  );

  const night = new Sim(level);
  night.setMode('night');
  placePlayerOn(night);
  assert.ok(night.tick({}).includes('Died'));
  assert.equal(night.state.persistent.deaths, 1);
});

test('a day-only enemy is not lethal in Night', () => {
  const level = enemyTestLevel({ enemies: [guard('day')] });
  const sim = new Sim(level);
  sim.setMode('night');
  placePlayerOn(sim);
  const events = sim.tick({});
  assert.equal(events.includes('Died'), false);
  assert.equal(sim.state.status, 'playing');
  assert.equal(sim.state.persistent.deaths, 0);
  assert.equal(
    enemyOverlapsPlayer(
      sim.state.world.enemies[0],
      sim.state.persistent.player,
    ),
    true,
  );

  const day = new Sim(level);
  placePlayerOn(day);
  assert.ok(day.tick({}).includes('Died'));
  assert.equal(day.state.persistent.deaths, 1);
});

test('an enemy with no authored mode stays lethal in both layers', () => {
  const level = enemyTestLevel({ enemies: [guard()] });
  for (const mode of ['day', 'night'] as const) {
    const sim = new Sim(level);
    sim.setMode(mode);
    placePlayerOn(sim);
    assert.ok(sim.tick({}).includes('Died'), `${mode} contact kills`);
    assert.equal(sim.state.status, 'dead');
    assert.equal(sim.state.persistent.deaths, 1);
  }
});

test('the kill-time layer rule matches the renderer and defaults to both', () => {
  const dayDef = guard('day');
  const nightDef = guard('night');
  const bothDef = guard('both');
  const plainDef = guard();
  const enemy = createEnemyState(dayDef);
  const player = playerOn(enemy);

  assert.equal(isEnemyStateInMode(enemy, [dayDef], 'day'), true);
  assert.equal(isEnemyStateInMode(enemy, [dayDef], 'night'), false);
  assert.equal(isEnemyStateInMode(enemy, [nightDef], 'night'), true);
  assert.equal(isEnemyStateInMode(enemy, [nightDef], 'day'), false);
  assert.equal(isEnemyStateInMode(enemy, [bothDef], 'night'), true);
  assert.equal(isEnemyStateInMode(enemy, [plainDef], 'day'), true);
  for (const mode of ['day', 'night'] as const) {
    for (const def of [dayDef, nightDef, bothDef, plainDef]) {
      assert.equal(
        isEnemyStateInMode(enemy, [def], mode),
        isEntityVisibleInMode(def.mode, mode),
      );
    }
    // An orphan state has no authored layer, so it stays lethal like the
    // renderer's missing-def default.
    assert.equal(isEnemyStateInMode({ id: 'orphan' }, [], mode), true);
    assert.equal(
      isEnemyStateInMode({ id: 'orphan' }, [], mode),
      isEntityVisibleInMode(undefined, mode),
    );
  }

  const enemies = [enemy];
  assert.equal(findEnemyHit(enemies, player, [dayDef], 'night'), null);
  assert.equal(findEnemyHit(enemies, player, [dayDef], 'day'), enemy);
  assert.equal(
    findEnemyHit(enemies, player),
    enemy,
    'legacy path stays unfiltered',
  );

  const state = createInitialSimState();
  state.world.enemies = [enemy];
  state.persistent.player = player;
  const level = enemyTestLevel({ enemies: [nightDef] });
  assert.equal(killPlayerByEnemy(state, level), null);
  assert.equal(state.status, 'playing');
  assert.equal(state.persistent.deaths, 0);
  assert.equal(killPlayerByEnemy(state), enemy);
  assert.equal(state.status, 'dead');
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
