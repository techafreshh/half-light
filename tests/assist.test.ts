import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSIST_SPEED_SCALE,
  Game,
  assistTimeScale,
} from '../src/game/Game.ts';
import {
  FIXED_STEP_SECONDS,
  advanceAccumulator,
} from '../src/game/Loop.ts';
import {
  LEVEL_REGISTRY,
  assistCheckpointForLevel,
} from '../src/levels/index.ts';
import { GhostRecorder } from '../src/ghost/GhostRecorder.ts';
import { level09Knot } from '../src/levels/level-09-knot.ts';
import {
  ASSIST_REWIND_CAPACITY,
  REWIND_CAPACITY,
  RewindBuffer,
  cloneRewindableState,
} from '../src/sim/RewindBuffer.ts';
import { Sim } from '../src/sim/Sim.ts';
import type { RewindableState } from '../src/sim/types.ts';

function createWorld(): RewindableState {
  return {
    movers: [{ id: 'lift', x: 0, y: 0 }],
    crumbles: [{ id: 'bridge', integrity: 1, collapsed: false }],
    enemies: [{ id: 'stalker', x: 0, y: 0, direction: 1 }],
    projectiles: [],
  };
}

function stepWorld(world: RewindableState, tick: number): void {
  for (const mover of world.movers) {
    mover.x = Math.sin(tick / 7) * 4;
    mover.y = Math.cos(tick / 11) * 2;
  }
  for (const enemy of world.enemies) {
    enemy.x = tick % 40;
    enemy.direction = tick % 80 < 40 ? 1 : -1;
  }
  for (const crumble of world.crumbles) {
    crumble.integrity = Math.max(0, 1 - (tick % 90) / 100);
    crumble.collapsed = crumble.integrity === 0;
  }
}

test('Assist speed is exactly 0.75x and leaves 60 Hz ticks untouched', () => {
  assert.equal(ASSIST_SPEED_SCALE, 0.75);
  assert.equal(assistTimeScale(true), 0.75);
  assert.equal(assistTimeScale(false), 1);

  const game = new Game({ assist: true });
  assert.equal(game.assist, true);
  assert.equal(game.timeScale, 0.75);
  assert.equal(game.toggleAssist(), false);
  assert.equal(game.timeScale, 1);
});

test('60 one-second frames at 60 fps produce 45 +/-2 sim ticks in Assist', () => {
  let assistedAccumulator = 0;
  let assistedTicks = 0;
  let normalAccumulator = 0;
  let normalTicks = 0;
  for (let frame = 0; frame < 60; frame += 1) {
    const assisted = advanceAccumulator(
      assistedAccumulator,
      FIXED_STEP_SECONDS,
      FIXED_STEP_SECONDS,
      undefined,
      ASSIST_SPEED_SCALE,
    );
    assistedAccumulator = assisted.accumulator;
    assistedTicks += assisted.ticks;

    const normal = advanceAccumulator(
      normalAccumulator,
      FIXED_STEP_SECONDS,
    );
    normalAccumulator = normal.accumulator;
    normalTicks += normal.ticks;
  }
  assert.equal(normalTicks, 60);
  assert.ok(
    assistedTicks >= 43 && assistedTicks <= 47,
    `Assist produced ${assistedTicks} ticks, expected 45 +/-2`,
  );

  // The boolean/options forms resolve to the same scale for loop callers.
  const viaBoolean = advanceAccumulator(0, 0.25, undefined, undefined, true);
  const viaOptions = advanceAccumulator(0, 0.25, undefined, undefined, {
    assist: true,
  });
  assert.deepEqual(viaBoolean, viaOptions);
});

test('capacity resizes mid-ring, keeping newest frames and clamping the cursor', () => {
  const buffer = new RewindBuffer(REWIND_CAPACITY);
  const world = createWorld();
  for (let tick = 1; tick <= 400; tick += 1) {
    stepWorld(world, tick);
    buffer.record(world, tick);
  }
  assert.equal(buffer.capacity, REWIND_CAPACITY);
  assert.equal(buffer.oldestTick, 41);

  buffer.setCapacity(ASSIST_REWIND_CAPACITY);
  assert.equal(buffer.capacity, 600);
  assert.equal(buffer.capacityTicks, 600);
  assert.equal(buffer.oldestTick, 41, 'growing keeps every retained frame');
  assert.equal(buffer.headTick, 400);

  buffer.readAt(60);
  buffer.setCapacity(REWIND_CAPACITY);
  assert.equal(buffer.capacity, REWIND_CAPACITY);
  assert.equal(buffer.oldestTick, 41, 'shrinking keeps the newest 360 frames');
  assert.equal(buffer.cursorTick, 60);
  assert.equal(buffer.hasTick(60), true);

  const heavilyTrimmed = new RewindBuffer(600);
  for (let tick = 1; tick <= 600; tick += 1) {
    stepWorld(world, tick);
    heavilyTrimmed.record(world, tick);
  }
  heavilyTrimmed.readAt(1);
  heavilyTrimmed.setCapacity(REWIND_CAPACITY);
  assert.equal(heavilyTrimmed.oldestTick, 241);
  assert.equal(heavilyTrimmed.cursorTick, 241);
  assert.equal(heavilyTrimmed.hasTick(240), false);
});

test('Assist keeps ten seconds of exact rewind history', () => {
  const buffer = new RewindBuffer(ASSIST_REWIND_CAPACITY);
  const world = createWorld();
  const expected: RewindableState[] = [];
  for (let tick = 1; tick <= ASSIST_REWIND_CAPACITY; tick += 1) {
    stepWorld(world, tick);
    buffer.record(world, tick);
    expected[tick] = cloneRewindableState(world);
  }

  assert.equal(buffer.headTick, 600);
  assert.equal(buffer.oldestTick, 1);
  assert.equal(buffer.size, 600);
  assert.equal(buffer.ageOf(buffer.oldestTick), 599);

  const replayed = buffer.readAt(1);
  for (let tick = 2; tick <= ASSIST_REWIND_CAPACITY; tick += 1) {
    stepWorld(replayed, tick);
  }
  assert.deepEqual(replayed, expected[ASSIST_REWIND_CAPACITY]);
});

test('every authored level defines an alternate Assist checkpoint', () => {
  for (const entry of LEVEL_REGISTRY) {
    if (!entry.def) continue;
    const point = assistCheckpointForLevel(entry.level);
    assert.ok(point, `${entry.id} must define an Assist checkpoint`);
    const sim = new Sim(entry.def, { assist: true });
    assert.equal(sim.checkpoints.length, entry.def.checkpoints.length + 1);
    assert.deepEqual(sim.checkpoints.at(-1), point);
    assert.equal(sim.rewindBuffer.capacity, 600);
    // The alternate point is real geometry: standing on it touches it.
    sim.setPlayer({ x: point.x, y: point.y, vx: 0, vy: 0 });
    assert.ok(
      sim.tick({}).includes('Checkpoint'),
      `${entry.id} Assist checkpoint must be collidable`,
    );
    assert.deepEqual(sim.respawnPosition, point);
  }
});

test('assignment toggles Assist and resizes the ring like the setters do', () => {
  const sim = new Sim(level09Knot);
  sim.assist = true;
  assert.equal(sim.assist, true);
  assert.equal(sim.rewindBuffer.capacity, 600);
  assert.equal(sim.checkpoints.length, 2);
  sim.assist = false;
  assert.equal(sim.assist, false);
  assert.equal(sim.rewindBuffer.capacity, 360);

  const buffer = new RewindBuffer(REWIND_CAPACITY);
  buffer.capacity = ASSIST_REWIND_CAPACITY;
  assert.equal(buffer.capacity, 600);

  const game = new Game();
  game.assist = true;
  assert.equal(game.timeScale, 0.75);
});

test('a ghost recorded with a mid-run Assist toggle stays flagged', () => {
  const recorder = new GhostRecorder({ levelId: 'level-09-the-knot' });
  recorder.record(0, 0);
  assert.equal(recorder.setAssist(true), true);
  assert.equal(recorder.setAssist(false), true, 'the flag latches for the run');
  const ghost = recorder.finish(1000);
  assert.equal(ghost.assist, true);
  assert.equal(recorder.assist, true);
});

test('Level 9 enables its extra checkpoint mid-run without a reload', () => {
  const sim = new Sim(level09Knot);
  const originalX = sim.player.x;
  assert.equal(sim.rewindBuffer.capacity, 360);
  assert.equal(sim.checkpoints.length, 1);
  assert.equal(sim.assistCheckpoint, null);

  assert.equal(sim.setAssist(true), true);
  assert.equal(sim.assist, true);
  assert.equal(sim.rewindBuffer.capacity, 600);
  assert.equal(sim.checkpoints.length, 2);
  assert.equal(sim.player.x, originalX, 'the mid-run toggle keeps the run');
  assert.equal(sim.state.tick, 0);

  const extra = sim.assistCheckpoint as Sim['assistCheckpoint'];
  assert.ok(extra);
  assert.deepEqual(sim.checkpoints.at(-1), extra);
  sim.setPlayer({ x: extra.x, y: extra.y });
  const events = sim.tick({});
  assert.ok(events.includes('Checkpoint'));
  assert.ok(
    sim.state.persistent.activatedCheckpoints.includes('checkpoint-1'),
  );
  assert.deepEqual(sim.respawnPosition, extra);

  const deathsBefore = sim.getDeaths();
  assert.equal(sim.setAssist(false), false);
  assert.equal(sim.rewindBuffer.capacity, 360);
  assert.equal(sim.checkpoints.length, 1);
  assert.equal(sim.assistCheckpoint, null);
  assert.equal(sim.player.x, extra.x, 'turning Assist off keeps the run too');
  assert.equal(sim.getDeaths(), deathsBefore);
});

test('Assist runs still count the timer and deaths in sim ticks', () => {
  const sim = new Sim(level09Knot, { assist: true });
  for (let tick = 0; tick < 45; tick += 1) sim.tick({});
  assert.equal(sim.getTimerTicks(), 45);
  assert.equal(sim.getDeaths(), 0);
  assert.equal(sim.die(), true);
  assert.equal(sim.getDeaths(), 1);
  for (let tick = 0; tick < 5; tick += 1) sim.tick({});
  assert.equal(sim.getTimerTicks(), 50);
});
