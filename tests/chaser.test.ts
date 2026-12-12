import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHASER_HEIGHT,
  CHASER_WIDTH,
  advanceChaser,
  chaserOverlapsPlayer,
  chaserRect,
  createChaserState,
  findChaserHit,
  sampleChaserPosition,
  stepChaser,
} from '../src/entities/Chaser.ts';
import {
  LEVEL_10_FINALE,
  LEVEL_10_THE_FINALE,
  getLevelDef,
  level10Finale,
  level10TheFinale,
} from '../src/levels/index.ts';
import { isLevelDef, type LevelDef } from '../src/levels/types.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import { cloneRewindableState } from '../src/sim/RewindBuffer.ts';
import { Sim } from '../src/sim/Sim.ts';
import {
  REWINDABLE_STATE_FIELDS,
  createInitialPlayerState,
} from '../src/sim/types.ts';

const IDLE: InputFrame = {
  move: 0,
  jumpPressed: false,
  jumpHeld: false,
  swapPressed: false,
};
const RUN: InputFrame = { ...IDLE, move: 1 };

/** Small level so a Night contact happens in a handful of ticks. */
const closeChaseLevel: LevelDef = {
  id: 'chase-test',
  name: 'Chase test',
  spawn: { x: 0, y: 0.5 },
  goal: { x: 20, y: 0.9 },
  solids: [{ x: -10, y: -1, width: 40, height: 1, mode: 'both' }],
  movers: [],
  crumbles: [],
  enemies: [],
  emitters: [],
  sparks: [],
  checkpoints: [],
  chaser: {
    id: 'test-chaser',
    start: { x: -3, y: 1.2 },
    speedTilesPerSecond: 4.5,
    direction: 1,
  },
};

function levelChaser() {
  const chaser = level10Finale.chaser;
  assert.ok(chaser);
  return chaser;
}

function recordEscapeTape(): { tape: InputFrame[]; events: string[] } {
  const driver = new Sim(level10Finale);
  const tape: InputFrame[] = [];
  const events: string[] = [];
  for (let tick = 0; tick < 900; tick += 1) {
    tape.push({ ...RUN });
    const emitted = driver.tick(RUN);
    events.push(...emitted);
    if (emitted.includes('GoalReached')) return { tape, events };
  }
  return { tape, events };
}

test('the chaser clock only advances, including Night requests', () => {
  const def = levelChaser();
  const state = createChaserState(def);
  assert.ok(state);
  assert.deepEqual({ x: state.x, y: state.y }, def.start);
  assert.equal(state.ticks, 0);

  for (let tick = 0; tick < 120; tick += 1) stepChaser(state, def, 'day');
  const dayEnd = state.x;
  assert.equal(state.ticks, 120);

  for (let tick = 0; tick < 120; tick += 1) stepChaser(state, def, 'night');
  // Acceptance: the Night position is never behind the Day end position.
  assert.ok(state.x >= dayEnd - 1e-6, 'Night must not retreat the chaser');
  assert.equal(state.ticks, 240);
  assert.ok(
    Math.abs(
      state.x -
        (dayEnd + (120 * def.speedTilesPerSecond) / 60),
    ) < 1e-6,
    'Night advances the same forward distance as Day',
  );

  // A negative step cannot rewind the body either.
  const before = state.x;
  advanceChaser(state, def, -30);
  assert.ok(state.x >= before - 1e-6);
  stepChaser(state, def, { mode: 'night', ticks: -10 });
  assert.ok(state.x > before);
});

test('the chaser is excluded from snapshots and persists through Night', () => {
  const def = levelChaser();
  const sim = new Sim(level10Finale);
  assert.deepEqual(Object.keys(sim.state.world), [...REWINDABLE_STATE_FIELDS]);
  assert.equal('chaser' in sim.state.world, false, 'not part of the world ring');
  assert.deepEqual(
    Object.keys(cloneRewindableState(sim.state.world)),
    [...REWINDABLE_STATE_FIELDS],
  );
  assert.ok(sim.chaser);
  assert.equal(sim.chaser.id, def.id);

  for (let tick = 0; tick < 120; tick += 1) sim.tick(IDLE);
  const dayEnd = sim.chaser.x;
  assert.equal(sim.state.persistent.deaths, 0);

  assert.ok(sim.tick({ ...IDLE, swapPressed: true }).includes('SwappedNight'));
  for (let tick = 0; tick < 119; tick += 1) sim.tick(IDLE);
  assert.ok(sim.chaser.x >= dayEnd - 1e-6, 'Night never pulls the chaser back');
  assert.ok(sim.chaser.x > dayEnd, 'Night still advances the chaser');
  assert.equal(sim.state.persistent.deaths, 0);
});

test('a stand-still finale tape is caught inside 600 ticks', () => {
  const sim = new Sim(level10Finale);
  const events: string[] = [];
  for (let tick = 0; tick < 600; tick += 1) events.push(...sim.tick(IDLE));

  assert.ok(events.includes('ChaserCaught'), 'the chaser must catch a stop');
  assert.ok(
    events.filter((event) => event === 'ChaserCaught').length >= 1,
    'each catch is a death transition, not a per-tick alarm',
  );
  assert.ok(sim.state.persistent.deaths >= 1);
});

test('touch is lethal in Night as well as Day', () => {
  const sim = new Sim(closeChaseLevel);
  assert.ok(sim.chaser);
  const startX = sim.chaser.x;
  const events: string[] = [...sim.tick({ ...IDLE, swapPressed: true })];
  assert.ok(events.includes('SwappedNight'));
  for (let tick = 0; tick < 60; tick += 1) {
    events.push(...sim.tick(IDLE));
    if (events.includes('ChaserCaught')) break;
  }
  assert.ok(events.includes('ChaserCaught'), 'Night contact still kills');
  assert.ok(sim.chaser.x > startX, 'the chaser advanced while Night ran');
  assert.equal(sim.state.persistent.deaths, 1);
});

test('a scripted escape tape emits ChaserEscaped with GoalReached', () => {
  const { tape, events } = recordEscapeTape();
  assert.ok(tape.length > 60 && tape.length < 900, `tape ${tape.length}`);
  assert.equal(events.includes('ChaserCaught'), false);

  const goalTick = events.indexOf('GoalReached');
  assert.ok(goalTick >= 0, 'the escape reaches the goal');
  assert.ok(events.includes('ChaserEscaped'), 'escape is announced');
  assert.ok(events.includes('DoorOpened'));
  assert.ok(
    events.indexOf('DoorOpened') < goalTick,
    'the door opens before the goal event',
  );

  // Replay fresh: the tape alone must escape without deaths.
  const sim = new Sim(level10Finale);
  const replay: string[] = [];
  for (const frame of tape) {
    const emitted = sim.tick(frame);
    replay.push(...emitted);
    if (emitted.includes('GoalReached')) break;
  }
  assert.ok(replay.includes('GoalReached'));
  assert.ok(replay.includes('ChaserEscaped'));
  assert.equal(sim.state.status, 'complete');
  assert.equal(sim.state.persistent.deaths, 0);
  assert.ok(sim.chaser);
  assert.ok(sim.chaser.x < sim.player.x, 'the runner is ahead of the shape');
});

test('a respawn starts a fresh chase instead of a guaranteed re-catch', () => {
  const sim = new Sim(level10Finale);
  let caught = false;
  for (let tick = 0; tick < 500; tick += 1) {
    if (sim.tick(IDLE).includes('ChaserCaught')) {
      caught = true;
      break;
    }
  }
  assert.equal(caught, true);
  for (let tick = 0; tick < 10; tick += 1) {
    sim.tick(IDLE);
    if (sim.state.status === 'playing') break;
  }
  assert.equal(sim.state.status, 'playing');
  assert.deepEqual(
    { x: sim.chaser?.x, y: sim.chaser?.y },
    {
      x: level10Finale.chaser?.start.x,
      y: level10Finale.chaser?.start.y,
    },
  );
  assert.equal(sim.chaser?.ticks, 0);
});

test('Level 10 authors the escape route and registers the chaser', () => {
  assert.equal(isLevelDef(level10Finale), true);
  assert.equal(level10Finale.id, 'level-10-the-finale');
  assert.equal(level10Finale.name, 'The finale');
  assert.equal(level10TheFinale, level10Finale);
  assert.equal(LEVEL_10_FINALE, level10Finale);
  assert.equal(LEVEL_10_THE_FINALE, level10Finale);
  assert.equal(getLevelDef(10), level10Finale);
  assert.equal(getLevelDef('level-10-the-finale'), level10Finale);

  const chaser = levelChaser();
  assert.equal(chaser.id, 'finale-chaser');
  assert.ok(chaser.start.x < level10Finale.spawn.x, 'starts behind the player');
  assert.ok(chaser.speedTilesPerSecond > 0);
  assert.ok(chaser.speedTilesPerSecond < 9, 'a running player can outrun it');
  const catchTicks =
    ((level10Finale.spawn.x - chaser.start.x - 0.95) /
      chaser.speedTilesPerSecond) *
    60;
  assert.ok(catchTicks > 240, 'a standstill survives the Day+Night comparison');
  assert.ok(catchTicks < 600, 'a standstill is caught inside the long tape');
  assert.equal(level10Finale.sparks.length, 3);
  assert.ok(level10Finale.checkpoints.length >= 1);
  assert.ok(level10Finale.goal.x > level10Finale.spawn.x);
  assert.equal(level10Finale.enemies.length, 0);
});

test('the chaser contact box matches its rendered size', () => {
  const def = levelChaser();
  const state = createChaserState(def);
  assert.ok(state);
  assert.deepEqual(chaserRect(state), {
    x: state.x - CHASER_WIDTH / 2,
    y: state.y - CHASER_HEIGHT / 2,
    width: CHASER_WIDTH,
    height: CHASER_HEIGHT,
  });

  const player = createInitialPlayerState({
    x: state.x,
    y: state.y,
    grounded: true,
  });
  assert.equal(chaserOverlapsPlayer(state, player), true);
  assert.equal(findChaserHit(state, player), state);
  assert.equal(findChaserHit(null, player), null);

  const far = createInitialPlayerState({ x: state.x + 20, y: state.y });
  assert.equal(findChaserHit(state, far), null);
  const moved = sampleChaserPosition(def, 120);
  assert.ok(moved.x > state.x);
});
