import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  checkpointId,
  lastCheckpointIndex,
  playerTouchesCheckpoint,
} from '../src/entities/Checkpoint.ts';
import { Door, goalDoorId, isDoorOpen, openDoor } from '../src/entities/Door.ts';
import {
  SPARKS_PER_LEVEL,
  collectSpark,
  isSparkCollected,
  nextSparkIndex,
  sparkId,
  sparkMask,
} from '../src/entities/Spark.ts';
import type { LevelDef } from '../src/levels/types.ts';
import {
  DEATH_FREEZE_TICKS,
  RESPAWN_BUDGET_TICKS,
  Sim,
  fallOutY,
} from '../src/sim/Sim.ts';
import type { SimStatus } from '../src/sim/types.ts';
import {
  Hud,
  formatHudDeaths,
  formatHudTime,
} from '../src/ui/Hud.ts';

function persistenceLevel(overrides: Partial<LevelDef> = {}): LevelDef {
  return {
    id: 'persistence-test',
    name: 'Persistence test',
    spawn: { x: 0, y: 0.5 },
    goal: { x: 40, y: 0.5 },
    solids: [{ x: -20, y: -1, width: 60, height: 1, mode: 'both' }],
    movers: [],
    crumbles: [],
    enemies: [],
    emitters: [],
    sparks: [
      { x: 1, y: 0.5 },
      { x: 5, y: 0.5 },
      { x: 9, y: 0.5 },
    ],
    checkpoints: [
      { x: 0, y: 0.5 },
      { x: 5, y: 0.5 },
    ],
    ...overrides,
  };
}

test('sparks stay collected through 120 Night ticks and a return to Day', () => {
  const level = persistenceLevel();
  const sim = new Sim(level);
  sim.setPlayer({ x: 1, y: 0.5, vx: 0, vy: 0 });

  const events = sim.tick({});
  assert.ok(events.includes('SparkCollected'));
  assert.equal(isSparkCollected(sim.state, 0), true);
  assert.equal(sparkMask(sim.state, level.id), 0b001);
  assert.deepEqual(sim.state.persistent.collectedSparks, [sparkId(0)]);

  assert.ok(sim.tick({ swapPressed: true }).includes('SwappedNight'));
  for (let tick = 0; tick < 120; tick += 1) sim.tick({});
  assert.equal(sim.mode, 'night');
  assert.equal(isSparkCollected(sim.state, 0), true);
  assert.equal(sparkMask(sim.state, level.id), 0b001);

  // A second pass over the empty spark position must not duplicate progress.
  sim.setPlayer({ x: 1, y: 0.5, vx: 0, vy: 0 });
  assert.equal(sim.tick({}).includes('SparkCollected'), false);

  sim.tick({ swapPressed: true });
  assert.equal(sim.mode, 'day');
  assert.equal(isSparkCollected(sim.state, 0), true);
  assert.deepEqual(sim.state.persistent.collectedSparks, [sparkId(0)]);
});

test('sparks are collectible in Night and the mask is a 3-bit record', () => {
  const level = persistenceLevel();
  const sim = new Sim(level);
  sim.setMode('night');
  sim.setPlayer({ x: 9, y: 0.5, vx: 0, vy: 0 });

  assert.ok(sim.tick({}).includes('SparkCollected'));
  assert.equal(isSparkCollected(sim.state, 'spark-2'), true);
  assert.equal(sparkMask(sim.state, level.id), 0b100);

  for (let index = 0; index < SPARKS_PER_LEVEL; index += 1) {
    collectSpark(sim.state, level.id, index);
  }
  assert.equal(sparkMask(sim.state, level.id), 0b111);
  assert.equal(sim.collectSparkAt(0), false, 'already-collected is a no-op');
  assert.equal(new Set(sim.state.persistent.collectedSparks).size, 3);
});

test('nextSparkIndex picks the lowest uncollected spark bit', () => {
  assert.equal(nextSparkIndex(0b000), 0);
  assert.equal(nextSparkIndex(0b001), 1);
  assert.equal(nextSparkIndex(0b010), 0);
  assert.equal(nextSparkIndex(0b011), 2);
  assert.equal(nextSparkIndex(0b101), 1);
  assert.equal(nextSparkIndex(0b111), null);
});

test('no-arg spark collection walks 0, 1, 2 and then reports full', () => {
  const sim = new Sim(persistenceLevel());
  assert.equal(sim.sparkMask, 0);
  assert.equal(sim.collectNextSpark(), true);
  assert.equal(sim.sparkMask, 0b001);
  assert.equal(sim.collectSpark(), true);
  assert.equal(sim.sparkMask, 0b011);
  assert.equal(sim.collectSpark(), true);
  assert.equal(sim.sparkMask, 0b111);
  assert.equal(
    sim.collectNextSpark(),
    false,
    'all three held: nothing left to claim',
  );
  assert.equal(sim.collectSpark(), false);
  assert.equal(sim.sparkMask, 0b111);
  assert.deepEqual(sim.state.persistent.collectedSparks, [
    sparkId(0),
    sparkId(1),
    sparkId(2),
  ]);
});

test('no-arg spark collection fills the lowest gap left by explicit grants', () => {
  const sim = new Sim(persistenceLevel());
  assert.equal(sim.collectSparkAt(2), true);
  assert.equal(sim.collectSpark(), true);
  assert.equal(sim.sparkMask, 0b101);
  assert.equal(sim.collectSpark(), true);
  assert.equal(sim.sparkMask, 0b111);
  assert.equal(sim.collectSparkAt(0), false, 'explicit re-collect stays a no-op');
});

test('death respawns at the last touched checkpoint within 500 ms', () => {
  const level = persistenceLevel();
  const sim = new Sim(level);

  // Spawn checkpoint, then the second one; both activate on touch.
  sim.tick({});
  assert.equal(lastCheckpointIndex(sim.state), 0);
  sim.setPlayer({ x: 5, y: 0.5, vx: 0, vy: 0 });
  const touchEvents = sim.tick({});
  assert.ok(touchEvents.includes('Checkpoint'));
  assert.ok(touchEvents.includes('SparkCollected'));
  assert.equal(lastCheckpointIndex(sim.state), 1);
  assert.equal(playerTouchesCheckpoint(sim.player, level.checkpoints[1]), true);
  assert.deepEqual(
    sim.state.persistent.activatedCheckpoints,
    [checkpointId(0), checkpointId(1)],
  );
  assert.deepEqual(sim.respawnPosition, { x: 5, y: 0.5 });

  // Door progress opened before death must survive the world reset too.
  assert.equal(openDoor(sim.state, level.id), true);

  while (sim.tickCount < 500) sim.tick({});
  // World changes after the checkpoint was captured are what death rewinds.
  sim.state.world.enemies.push({
    id: 'post-checkpoint-enemy',
    x: 30,
    y: 30,
    direction: 1,
  });

  sim.setPlayer({ x: 5, y: fallOutY(level) - 1, vx: 3, vy: -10 });
  const deathTick = sim.tickCount + 1;
  const deathEvents = sim.tick({});
  assert.ok(deathEvents.includes('Died'));
  assert.equal(sim.state.status, 'dead');
  assert.equal(sim.state.persistent.deaths, 1);
  assert.equal(sim.state.persistent.timerTicks, deathTick);

  let respawnTick = -1;
  for (let tick = 0; tick < RESPAWN_BUDGET_TICKS; tick += 1) {
    sim.tick({});
    const status = sim.state.status as SimStatus;
    if (status === 'playing') {
      respawnTick = sim.tickCount;
      break;
    }
  }
  assert.notEqual(respawnTick, -1, 'respawn must happen inside 500 ms');
  assert.ok(respawnTick - deathTick <= RESPAWN_BUDGET_TICKS);
  assert.ok(respawnTick - deathTick >= DEATH_FREEZE_TICKS);
  assert.deepEqual(
    { x: sim.player.x, y: sim.player.y },
    { x: 5, y: 0.5 },
  );
  assert.deepEqual(sim.player.vx, 0);
  assert.deepEqual(sim.player.vy, 0);
  assert.equal(sim.state.persistent.deaths, 1, 'death counter increments once');
  assert.ok(sim.state.persistent.timerTicks > 500, 'timer is never reset');
  assert.equal(isSparkCollected(sim.state, 1), true);
  assert.equal(isDoorOpen(sim.state, level.id), true);
  assert.deepEqual(sim.state.persistent.activatedCheckpoints, [
    checkpointId(0),
    checkpointId(1),
  ]);
  assert.deepEqual(
    sim.state.world.enemies,
    [],
    'world resets to the checkpoint snapshot',
  );
  assert.equal(sim.rewindBuffer.size, 1);
  assert.equal(sim.rewindBuffer.headTick, sim.tickCount);
});

test('authored hazards kill in either mode and respawn at spawn', () => {
  const level = persistenceLevel({
    hazards: [{ x: 2, y: 0, width: 1, height: 1 }],
  });
  const sim = new Sim(level);
  sim.setMode('night');
  sim.setPlayer({ x: 2.5, y: 0.5, vx: 0, vy: 0 });

  assert.ok(sim.tick({}).includes('Died'));
  assert.equal(sim.state.status, 'dead');
  assert.equal(sim.state.persistent.deaths, 1);
  for (let tick = 0; tick < RESPAWN_BUDGET_TICKS; tick += 1) sim.tick({});
  assert.equal(sim.state.status, 'playing');
  assert.equal(sim.mode, 'day', 'respawn restores the checkpoint mode');
  assert.deepEqual(
    { x: sim.player.x, y: sim.player.y },
    { x: level.spawn.x, y: level.spawn.y },
  );
});

test('doors stay open across swap cycles and Door aliases agree', () => {
  const sim = new Sim(persistenceLevel());
  assert.equal(isDoorOpen(sim.state, 'persistence-test'), false);
  assert.equal(openDoor(sim.state, 'persistence-test'), true);
  assert.equal(Door.isOpen(sim.state, 'persistence-test'), true);

  for (let cycle = 0; cycle < 3; cycle += 1) {
    sim.tick({ swapPressed: true });
    for (let tick = 0; tick < 20; tick += 1) sim.tick({});
    sim.tick({ swapPressed: true });
  }

  assert.equal(isDoorOpen(sim.state, 'persistence-test'), true);
  assert.deepEqual(sim.state.persistent.openedDoors, [
    goalDoorId('persistence-test'),
  ]);
  assert.equal(Door.open(sim.state, 'persistence-test'), false);
});

test('HUD formats the level clock and deaths as tiny top-centre stats', () => {
  assert.equal(formatHudTime(0), '0:00');
  assert.equal(formatHudTime(59), '0:00');
  assert.equal(formatHudTime(60), '0:01');
  assert.equal(formatHudTime(3660), '1:01');
  assert.equal(formatHudTime(Number.NaN), '0:00');
  assert.equal(formatHudDeaths(0), 'Deaths 0');
  assert.equal(formatHudDeaths(4.9), 'Deaths 4');

  const element = (): HTMLElement =>
    ({ textContent: '', dataset: {}, querySelector: () => null }) as unknown as HTMLElement;
  const root = element();
  const timer = element();
  const deaths = element();
  const hud = new Hud({ root, timer, deaths });
  hud.update({ timerTicks: 3660, deaths: 4 });
  assert.equal(timer.textContent, '1:01');
  assert.equal(deaths.textContent, 'Deaths 4');
  assert.equal(timer.dataset.timerTicks, '3660');
  assert.equal(root.dataset.deaths, '4');
  assert.deepEqual(hud.state, {
    timerTicks: 3660,
    deaths: 4,
    timer: '1:01',
    timerSeconds: 61,
    deathsLabel: 'Deaths 4',
  });

  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="hud-timer"'));
  assert.ok(html.includes('id="hud-deaths"'));
  assert.ok(html.includes('data-hud="timer"'));
  assert.ok(html.includes('data-hud="deaths"'));
  assert.ok(html.includes('class="hud-stats"'));
  assert.ok(html.includes('class="hud-left"'));
  assert.ok(html.includes('class="hud-right"'));
  assert.ok(/\.hud\s*\{[^}]*top:\s*1rem;[^}]*left:\s*50%;/s.test(html));
  // Timer/deaths own the centre column of the centred pill.
  assert.ok(/grid-template-columns:\s*1fr auto 1fr/.test(html));
  assert.ok(/\.hud-stats\s*\{[^}]*grid-column:\s*2;/s.test(html));
});
