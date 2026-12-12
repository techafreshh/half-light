import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputFrame, type InputFrame } from '../src/input/InputFrame.ts';
import { level07Window } from '../src/levels/level-07-window.ts';
import { Sim } from '../src/sim/Sim.ts';
import { tape as level07Tape } from './scripted/level-07.ts';
import {
  ASSIST_REWIND_CAPACITY,
  REWIND_CAPACITY,
  RewindBuffer,
  cloneRewindableState,
} from '../src/sim/RewindBuffer.ts';
import {
  REWINDABLE_STATE_FIELDS,
  type PlayerState,
  type RewindableState,
} from '../src/sim/types.ts';

function createWorld(): RewindableState {
  return {
    movers: [{ id: 'lift', x: 2, y: 3 }],
    crumbles: [{ id: 'bridge', integrity: 1, collapsed: false }],
    enemies: [{ id: 'stalker', x: 2, y: 0, direction: 1 }],
    projectiles: [
      { id: 'bullet', x: 0, y: 1, vx: 0.35, vy: 0.02, active: true },
    ],
  };
}

/** Deterministic input tape: the same tick always yields the same frame. */
function inputAt(tick: number): InputFrame {
  const phase = tick % 30;
  return createInputFrame({
    move: phase < 10 ? 1 : phase < 20 ? -1 : 0,
    jumpPressed: phase === 0,
    jumpHeld: phase < 8,
    swapPressed: tick % 45 === 0,
  });
}

/** Every dynamic field advances from the current world plus the tick's input. */
function stepWorld(world: RewindableState, input: InputFrame, tick: number): void {
  for (const mover of world.movers) {
    mover.x += input.move * 0.1;
    mover.y += input.jumpHeld ? 0.02 : -0.01;
  }

  for (const crumble of world.crumbles) {
    if (tick % 4 === 0) {
      crumble.integrity = Math.max(0, crumble.integrity - 0.05);
    }
    crumble.collapsed = crumble.integrity === 0;
  }

  for (const enemy of world.enemies) {
    enemy.x += enemy.direction * 0.03;
    if (enemy.x >= 4) enemy.direction = -1;
    if (enemy.x <= 1) enemy.direction = 1;
  }

  for (const projectile of world.projectiles) {
    if (!projectile.active) continue;
    projectile.x += projectile.vx;
    projectile.y += projectile.vy;
    if (projectile.x > 8) projectile.active = false;
  }
}

function advance(
  world: RewindableState,
  fromTick: number,
  toTick: number,
): void {
  for (let tick = fromTick; tick <= toTick; tick += 1) {
    stepWorld(world, inputAt(tick), tick);
  }
}

test('capacity defaults to 360 and Assist deepens it to 600', () => {
  assert.equal(REWIND_CAPACITY, 360);
  assert.equal(ASSIST_REWIND_CAPACITY, 600);
  assert.equal(new RewindBuffer().capacity, REWIND_CAPACITY);
  assert.equal(new RewindBuffer(ASSIST_REWIND_CAPACITY).capacity, 600);
  assert.throws(() => new RewindBuffer(0), RangeError);
});

test('Day 180: rewind 60 then replay the same inputs restores tick 180', () => {
  const buffer = new RewindBuffer();
  const world = createWorld();
  const expected: RewindableState[] = [];

  for (let tick = 1; tick <= 180; tick += 1) {
    stepWorld(world, inputAt(tick), tick);
    buffer.record(world, tick);
    expected[tick] = cloneRewindableState(world);
  }

  assert.equal(buffer.headTick, 180);
  assert.equal(buffer.oldestTick, 1);

  const replayed = buffer.readAt(120);
  assert.deepEqual(replayed, expected[120]);

  advance(replayed, 121, 180);
  assert.deepEqual(replayed, expected[180]);
});

test('Night at the floor holds the oldest frame while the player keeps moving', () => {
  const buffer = new RewindBuffer(10);
  const world = createWorld();
  const player = { x: 0, y: 0 };

  for (let tick = 1; tick <= 12; tick += 1) {
    stepWorld(world, inputAt(tick), tick);
    buffer.record(world, tick);
    player.x += 0.2;
    player.y += 0.05;
  }

  const oldestTick = buffer.oldestTick;
  assert.equal(oldestTick, 3);
  assert.equal(buffer.ageOf(oldestTick), 9);
  const oldest = buffer.readAt(oldestTick);

  buffer.beginNight();
  let atFloor = oldest;
  for (let step = 0; step < 10; step += 1) {
    player.x += 0.2;
    atFloor = buffer.stepBack();
  }

  assert.equal(buffer.cursorTick, oldestTick);
  assert.deepEqual(atFloor, oldest);
  assert.deepEqual(buffer.readAt(oldestTick - 50), oldest);

  const playerX = player.x;
  player.x += 0.2;
  player.y += 0.05;
  const stillAtFloor = buffer.stepBack();

  assert.deepEqual(stillAtFloor, oldest);
  assert.equal(buffer.cursorTick, oldestTick);
  assert.ok(player.x > playerX);
});

test('400 Day ticks with capacity 360 reports age 359 and keeps last 100 exact', () => {
  const buffer = new RewindBuffer(REWIND_CAPACITY);
  const world = createWorld();
  const expected: RewindableState[] = [];

  for (let tick = 1; tick <= 400; tick += 1) {
    stepWorld(world, inputAt(tick), tick);
    buffer.record(world, tick);
    expected[tick] = cloneRewindableState(world);
  }

  assert.equal(buffer.headTick, 400);
  assert.equal(buffer.oldestTick, 41);
  assert.equal(buffer.size, 360);
  assert.equal(buffer.isFull, true);
  assert.equal(buffer.ageOf(buffer.oldestTick), 359);
  assert.equal(buffer.ageOf(), 359);
  assert.equal(buffer.ageOf(buffer.headTick), 0);

  for (let tick = 301; tick <= 400; tick += 1) {
    const replayed = buffer.readAt(tick - 60);
    advance(replayed, tick - 59, tick);
    assert.deepEqual(replayed, expected[tick], `roundtrip at tick ${tick}`);
  }
});

test('resumeFrom truncates the abandoned future and records the new branch', () => {
  const buffer = new RewindBuffer();
  const world = createWorld();
  for (let tick = 1; tick <= 100; tick += 1) {
    stepWorld(world, inputAt(tick), tick);
    buffer.record(world, tick);
  }

  const branch = buffer.readAt(40);
  branch.movers[0].x = 99;
  branch.projectiles[0].active = false;

  buffer.resumeFrom(40);
  assert.equal(buffer.headTick, 40);
  assert.equal(buffer.hasTick(80), false);
  assert.throws(() => buffer.readAt(80), RangeError);

  buffer.record(branch);
  assert.equal(buffer.headTick, 41);
  assert.deepEqual(buffer.readAt(41), branch);
  assert.equal(buffer.hasTick(80), false);
  assert.equal(buffer.hasTick(40), true);
});

test('snapshots are isolated from live state and only hold rewindable fields', () => {
  const world = createWorld();
  const polluted = {
    ...world,
    player: { x: 7, y: 9 },
    collectedSparks: ['spark-a'],
    openedDoors: ['door-a'],
    activatedCheckpoints: ['checkpoint-a'],
  } as unknown as RewindableState;

  const buffer = new RewindBuffer(4);
  buffer.record(polluted, 1);
  world.movers[0].x = 42;
  world.projectiles[0].active = false;

  const snapshot = buffer.readAt(1);
  assert.deepEqual(Object.keys(snapshot), [...REWINDABLE_STATE_FIELDS]);
  assert.equal('player' in snapshot, false);
  assert.equal(snapshot.movers[0].x, 2);
  assert.equal(snapshot.projectiles[0].active, true);

  snapshot.movers[0].x = -5;
  assert.equal(buffer.readAt(1).movers[0].x, 2);
});

test('options-object and Assist constructors resolve the same capacities', () => {
  assert.equal(new RewindBuffer({ capacity: 600 }).capacity, 600);
  assert.equal(new RewindBuffer({ capacityTicks: 12 }).capacity, 12);
  assert.equal(new RewindBuffer({ assist: true }).capacity, 600);
  assert.equal(new RewindBuffer({ assist: true, capacity: 12 }).capacity, 12);
  assert.equal(RewindBuffer.assist().capacity, ASSIST_REWIND_CAPACITY);
  assert.throws(() => new RewindBuffer({ capacity: 0 }), RangeError);
});

test('collection and Day/Night aliases move the same cursor', () => {
  const buffer = new RewindBuffer(10);
  const world = createWorld();
  for (let tick = 1; tick <= 10; tick += 1) {
    stepWorld(world, inputAt(tick), tick);
    buffer.push(world, tick);
  }

  assert.equal(buffer.length, 10);
  assert.equal(buffer.head, 10);
  assert.equal(buffer.oldest, 1);
  assert.deepEqual(buffer.enterNight(), buffer.readAt(10));
  assert.equal(buffer.cursor, 10);
  buffer.rewind();
  buffer.rewind();
  assert.equal(buffer.cursorTick, 8);
  assert.deepEqual(buffer.current(), buffer.readAt(8));

  buffer.truncate();
  assert.equal(buffer.headTick, 8);
  assert.equal(buffer.hasTick(9), false);
  buffer.resumeDay();
  assert.equal(buffer.headTick, 8);
});

test('a SimState-shaped record unwraps the world and drops persistent fields', () => {
  const world = createWorld();
  const simState = {
    tick: 1,
    mode: 'day',
    status: 'playing',
    world,
    persistent: {
      player: { x: 7, y: 9 },
      collectedSparks: ['spark-a'],
      openedDoors: ['door-a'],
      activatedCheckpoints: ['checkpoint-a'],
      deaths: 2,
      timerTicks: 5,
    },
  } as unknown as RewindableState;

  const buffer = new RewindBuffer(4);
  buffer.record(simState, 1);
  const snapshot = buffer.readAt(1);
  assert.deepEqual(Object.keys(snapshot), [...REWINDABLE_STATE_FIELDS]);
  assert.equal(snapshot.movers.length, 1);
  assert.equal('persistent' in snapshot, false);
});

test('nested plain-data fields are deep-copied, not aliased', () => {
  const world = {
    movers: [{ id: 'lift', x: 2, y: 3, meta: { tags: ['a'] } }],
    crumbles: [],
    enemies: [],
    projectiles: [],
  } as unknown as RewindableState;

  const buffer = new RewindBuffer(4);
  buffer.record(world, 1);
  (world.movers[0] as unknown as { meta: { tags: string[] } }).meta.tags.push('b');

  const snapshot = buffer.readAt(1) as unknown as {
    movers: Array<{ meta: { tags: string[] } }>;
  };
  assert.deepEqual(snapshot.movers[0].meta.tags, ['a']);
});

test('tick-first recording and the default clock agree', () => {
  const world = createWorld();
  const tickFirst = new RewindBuffer(4);
  const auto = new RewindBuffer(4);
  tickFirst.record(1, world);
  auto.record(world);
  tickFirst.recordAt(2, world);
  auto.record(world);

  assert.equal(tickFirst.headTick, 2);
  assert.equal(auto.headTick, 2);
  assert.deepEqual(tickFirst.readAt(2), auto.readAt(2));
});

test('roundtrip invariant: a real Sim rewinds two seconds and re-simulates the identical world', () => {
  // Level 7's first 300 ticks are a pure Day run, so the replay window has no
  // mode switch of its own to account for: the checkpoint is exactly the
  // rewind ring's frame at T - K.
  const T = 300;
  const K = 120;
  const live = new Sim(level07Window);
  const players = new Array<PlayerState>(T + 1);
  const worlds = new Array<RewindableState>(T + 1);

  for (let tick = 1; tick <= T; tick += 1) {
    live.tick(level07Tape[tick - 1]);
    players[tick] = { ...live.player };
    worlds[tick] = cloneRewindableState(live.state.world);
  }

  const snapshot = live.rewindBuffer.readAt(T - K);
  assert.deepEqual(snapshot, worlds[T - K]);

  // Seed a fresh Sim with the rewound frame plus the player/progress that the
  // ring deliberately never rewinds, then play the recorded inputs forward.
  const replay = new Sim(level07Window);
  replay.state.world = cloneRewindableState(snapshot);
  replay.state.persistent.player = { ...players[T - K] };
  replay.state.mode = 'day';
  replay.state.tick = T - K;
  replay.state.persistent.timerTicks = T - K;
  replay.rewindBuffer.clear();
  replay.rewindBuffer.record(replay.state.world, T - K);

  for (let tick = T - K + 1; tick <= T; tick += 1) {
    replay.tick(level07Tape[tick - 1]);
  }

  assert.deepEqual(replay.state.world, worlds[T]);
  assert.deepEqual(
    { x: replay.player.x, y: replay.player.y },
    { x: players[T].x, y: players[T].y },
  );
});

test('roundtrip invariant: Sim Night rewinds two seconds and Day replay restores the world', () => {
  // Same pure-Day Level 7 window as above, but driven through the real swap
  // mechanic instead of a hand-seeded buffer snapshot. Night never rewinds
  // the player, so only the world is asserted: 120 Night ticks step it back
  // exactly two seconds, and replaying the recorded Day inputs after swapping
  // back must reproduce the original tick-T world frame for frame.
  const T = 300;
  const K = 120;
  const live = new Sim(level07Window);
  const worlds = new Array<RewindableState>(T + 1);

  for (let tick = 1; tick <= T; tick += 1) {
    live.tick(level07Tape[tick - 1]);
    worlds[tick] = cloneRewindableState(live.state.world);
  }

  live.tick(createInputFrame({ move: 1, swapPressed: true }));
  for (let step = 1; step < K; step += 1) {
    live.tick(createInputFrame({ move: 1 }));
  }
  assert.equal(live.state.mode, 'night');
  assert.equal(live.rewindBuffer.cursorTick, T - K);
  assert.deepEqual(live.state.world, worlds[T - K]);

  // The swap-back tick replays recorded tick T - K + 1; the loop then plays
  // the remaining recorded ticks through T (tape indices are zero-based).
  live.tick(createInputFrame({ move: 1, swapPressed: true }));
  for (let tick = T - K + 1; tick <= T - 1; tick += 1) {
    live.tick(level07Tape[tick]);
  }

  assert.equal(live.state.mode, 'day');
  assert.deepEqual(live.state.world, worlds[T]);
});
