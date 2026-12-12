import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceMover,
  createMoverState,
  createMoverStates,
  moverPeriodTicks,
  moverRect,
  sampleMoverPosition,
  stepMovers,
} from '../src/entities/Mover.ts';
import { level02Momentum } from '../src/levels/level-02-momentum.ts';
import type { LevelDef, MoverDef } from '../src/levels/types.ts';
import { Sim } from '../src/sim/Sim.ts';
import { World } from '../src/sim/World.ts';

const slide: MoverDef = {
  id: 'slide',
  rect: { x: 0, y: 1, width: 2, height: 0.4 },
  waypoints: [
    { x: 0, y: 1 },
    { x: 6, y: 1 },
  ],
  periodSeconds: 4,
  phaseSeconds: 0,
  mode: 'both',
};

function createLevel(overrides: Partial<LevelDef> = {}): LevelDef {
  return {
    id: 'mover-test',
    name: 'Mover test',
    spawn: { x: 0, y: 0.5 },
    goal: { x: 50, y: 0.5 },
    solids: [{ x: -20, y: -1, width: 100, height: 1, mode: 'both' }],
    movers: [slide],
    crumbles: [],
    enemies: [],
    emitters: [],
    sparks: [
      { x: 0, y: 2 },
      { x: 1, y: 2 },
      { x: 2, y: 2 },
    ],
    checkpoints: [{ x: 0, y: 0.5 }],
    ...overrides,
  };
}

test('a 240-tick mover traverses its waypoints and returns to the start', () => {
  assert.equal(moverPeriodTicks(slide), 240);
  const state = createMoverState(slide);
  assert.deepEqual(state, { id: 'slide', x: 0, y: 1, phaseTicks: 0 });

  advanceMover(state, slide, 60);
  assert.deepEqual(state, { id: 'slide', x: 3, y: 1, phaseTicks: 60 });
  advanceMover(state, slide, 60);
  assert.deepEqual(state, { id: 'slide', x: 6, y: 1, phaseTicks: 120 });
  advanceMover(state, slide, 120);
  assert.deepEqual(state, { id: 'slide', x: 0, y: 1, phaseTicks: 0 });

  assert.deepEqual(
    sampleMoverPosition(slide, 30),
    { x: 1.5, y: 1 },
  );
});

test('mover positions are a pure function of the recorded phase', () => {
  const first = createMoverState(slide);
  const second = createMoverState(slide);
  advanceMover(first, slide, 60);
  advanceMover(second, slide, 30);
  advanceMover(second, slide, 30);
  assert.deepEqual(first, second);
  assert.deepEqual(first, {
    id: 'slide',
    x: sampleMoverPosition(slide, 60).x,
    y: sampleMoverPosition(slide, 60).y,
    phaseTicks: 60,
  });
  assert.deepEqual(moverRect(slide, first), {
    x: first.x,
    y: 1,
    width: 2,
    height: 0.4,
  });
});

test('Sim Day 120 then Night 120 returns the mover to its start within 1e-6', () => {
  const sim = new Sim(createLevel());
  const start = { ...sim.state.world.movers[0] };
  assert.equal(start.x, 0);
  assert.equal(start.y, 1);

  for (let tick = 0; tick < 120; tick += 1) sim.tick({});
  assert.deepEqual(sim.state.world.movers[0], {
    id: 'slide',
    x: 6,
    y: 1,
    phaseTicks: 120,
  });

  sim.setMode('night');
  for (let tick = 0; tick < 120; tick += 1) sim.tick({});
  assert.equal(sim.mode, 'night');

  const end = sim.state.world.movers[0];
  assert.ok(Math.abs(end.x - start.x) <= 1e-6, `x drifted to ${end.x}`);
  assert.ok(Math.abs(end.y - start.y) <= 1e-6, `y drifted to ${end.y}`);
  assert.equal(end.phaseTicks, start.phaseTicks);
});

test('Night rewind then Day replay returns the mover to the recorded tick', () => {
  const sim = new Sim(createLevel());
  for (let tick = 0; tick < 120; tick += 1) sim.tick({});
  const expected = { ...sim.state.world.movers[0] };

  sim.setMode('night');
  for (let tick = 0; tick < 60; tick += 1) sim.tick({});
  assert.deepEqual(sim.state.world.movers[0], {
    id: 'slide',
    x: 3,
    y: 1,
    phaseTicks: 60,
  });

  sim.setMode('day');
  for (let tick = 0; tick < 60; tick += 1) sim.tick({});
  assert.deepEqual(sim.state.world.movers[0], expected);
});

test('World collision follows the mover position, not its authored rect', () => {
  const world = new World(createLevel());
  const probe = { x: 0.1, y: 1.1, width: 0.2, height: 0.2 };
  assert.equal(world.collides(probe), true);

  advanceMover(world.movers[0], slide, 120);
  assert.equal(world.collides(probe), false);
  const atFarEnd = { x: 6.1, y: 1.1, width: 0.2, height: 0.2 };
  assert.equal(world.collides(atFarEnd), true);
});

test('a World clone copies the live mover cycle and its collision', () => {
  const world = new World(createLevel());
  advanceMover(world.movers[0], slide, 120);
  const authored = { x: 0.1, y: 1.1, width: 0.2, height: 0.2 };
  const live = { x: 6.1, y: 1.1, width: 0.2, height: 0.2 };

  const clone = new World(world);

  assert.deepEqual(clone.movers, world.movers);
  assert.notEqual(clone.movers, world.movers);
  assert.notEqual(clone.movers[0], world.movers[0]);
  assert.equal(clone.collides(live), true);
  assert.equal(clone.collides(authored), false);
});

test('a World clone reads the live Level 2 platform position, not its authored phase', () => {
  const def = level02Momentum.movers[0];
  const world = new World(level02Momentum);
  advanceMover(world.movers[0], def, 60);
  assert.equal(world.movers[0].x, 3.35);

  const clone = new World(world);

  assert.equal(clone.movers[0].x, 3.35);
  assert.equal(clone.movers[0].phaseTicks, 60);
  assert.notEqual(clone.movers[0].x, def.rect.x);
  // The live platform spans 3.35..7.85; the authored one spans -0.3..4.2.
  assert.equal(
    clone.collides({ x: 7, y: 0.1, width: 0.2, height: 0.2 }),
    true,
  );
  assert.equal(
    clone.collides({ x: -0.2, y: 0.1, width: 0.2, height: 0.2 }),
    false,
  );
});

test('a World clone keeps a mover position assigned directly on the source', () => {
  const world = new World(level02Momentum);
  // Tools may park a platform by writing its state directly rather than by
  // advancing its phase; the copy must keep that exact position instead of
  // resampling the authored def at the recorded phase.
  world.movers[0].x = 3.35;

  const clone = new World(world);

  assert.equal(clone.movers[0].x, 3.35);
  assert.equal(
    clone.collides({ x: 7, y: 0.1, width: 0.2, height: 0.2 }),
    true,
  );
  assert.equal(
    clone.collides({ x: -0.2, y: 0.1, width: 0.2, height: 0.2 }),
    false,
  );
});

test('a World clone advances independently of its source', () => {
  const world = new World(createLevel());
  advanceMover(world.movers[0], slide, 60);
  const clone = new World(world);

  advanceMover(clone.movers[0], slide, 60);

  assert.equal(world.movers[0].x, 3);
  assert.equal(world.movers[0].phaseTicks, 60);
  assert.equal(clone.movers[0].x, 6);
  assert.equal(clone.movers[0].phaseTicks, 120);
});

test('a standing player is carried by the mover in Day and back in Night', () => {
  const sim = new Sim(createLevel());
  for (let tick = 0; tick < 60; tick += 1) sim.tick({});
  assert.equal(sim.state.world.movers[0].x, 3);

  // Stand centred on the mover top (rect y 1 + height 0.4, centre +0.5).
  sim.setPlayer({ x: 3.5, y: 1.9, vx: 0, vy: 0, grounded: true });

  sim.tick({});
  assert.equal(sim.state.world.movers[0].phaseTicks, 61);
  assert.ok(Math.abs(sim.player.x - 3.55) <= 1e-9, `x=${sim.player.x}`);
  assert.equal(sim.player.grounded, true);

  sim.setMode('night');
  sim.tick({});
  assert.equal(sim.state.world.movers[0].phaseTicks, 60);
  assert.ok(Math.abs(sim.player.x - 3.5) <= 1e-9, `x=${sim.player.x}`);
  assert.equal(sim.player.grounded, true);
});

test('a rider standing on two movers is carried by both platform deltas', () => {
  const slowerSlide: MoverDef = {
    ...slide,
    id: 'slide-slow',
    rect: { x: 0.5, y: 1, width: 2, height: 0.4 },
    waypoints: [
      { x: 0.5, y: 1 },
      { x: 3.5, y: 1 },
    ],
  };
  const sim = new Sim(
    createLevel({
      movers: [slide, slowerSlide],
      spawn: { x: 1.25, y: 1.9 },
    }),
  );
  assert.equal(sim.player.grounded, true);

  // One tick moves the first platform +0.05 and the slower second +0.025;
  // the rider straddles both tops, so both deltas must reach the player.
  sim.tick({});
  assert.ok(
    Math.abs(sim.state.world.movers[0].x - 0.05) <= 1e-9,
    `first mover x=${sim.state.world.movers[0].x}`,
  );
  assert.ok(
    Math.abs(sim.state.world.movers[1].x - 0.525) <= 1e-9,
    `second mover x=${sim.state.world.movers[1].x}`,
  );
  assert.ok(Math.abs(sim.player.x - 1.325) <= 1e-9, `x=${sim.player.x}`);
  assert.equal(sim.player.grounded, true);

  sim.setMode('night');
  sim.tick({});
  assert.ok(Math.abs(sim.player.x - 1.25) <= 1e-9, `x=${sim.player.x}`);
  assert.equal(sim.player.grounded, true);
});

test('a mid-air swap with vx 5 keeps vx 5 after the mode change', () => {
  const sim = new Sim(createLevel());
  sim.setPlayer({ x: 0, y: 5, vx: 5, vy: 0, grounded: false });

  const events = sim.tick({ swapPressed: true });

  assert.ok(events.includes('SwappedNight'));
  assert.equal(sim.mode, 'night');
  assert.equal(sim.player.vx, 5);
  assert.equal(sim.player.vy, 0);
});

test('a period authored in ticks resolves instead of the 240-tick default', () => {
  assert.equal(moverPeriodTicks({ ...slide, periodTicks: 120 }), 120);
  assert.equal(moverPeriodTicks(slide), 240);
  assert.deepEqual(createMoverStates({ movers: [slide] }), [
    createMoverState(slide),
  ]);
});

test('stepMovers Day 120 then Night 120 returns to the start within 1e-6', () => {
  const world = { movers: [createMoverState(slide)] };
  const level = { movers: [slide] };
  stepMovers(world, level, { mode: 'day', ticks: 120 });
  assert.deepEqual(world.movers[0], {
    id: 'slide',
    x: 6,
    y: 1,
    phaseTicks: 120,
  });
  stepMovers(world, level, { mode: 'night', ticks: 120 });
  assert.ok(Math.abs(world.movers[0].x) <= 1e-6);
  assert.ok(Math.abs(world.movers[0].y - 1) <= 1e-6);
  assert.equal(world.movers[0].phaseTicks, 0);
});

test('a mover list replaced in SimState drives advance and collision', () => {
  const sim = new Sim(createLevel());
  sim.state.world.movers = [
    { id: 'slide', x: 0, y: 1, phaseTicks: 0 },
  ];
  for (let tick = 0; tick < 120; tick += 1) sim.tick({});
  assert.equal(sim.state.world.movers[0].x, 6);
  assert.equal(sim.world.movers, sim.state.world.movers);
  assert.equal(
    sim.world.collides({ x: 6.1, y: 1.1, width: 0.2, height: 0.2 }),
    true,
  );
});

test('respawn restores mover positions and collision follows the restored state', () => {
  const sim = new Sim(createLevel());
  for (let tick = 0; tick < 60; tick += 1) sim.tick({});
  assert.equal(sim.state.world.movers[0].x, 3);

  sim.die();
  while (sim.isDead) sim.tick({});

  const mover = sim.state.world.movers[0];
  assert.ok(mover.x < 0.2, `mover returned to the checkpoint, x=${mover.x}`);
  assert.equal(
    sim.world.collides({ x: mover.x + 0.1, y: 1.1, width: 0.2, height: 0.2 }),
    true,
    'the world collides with the mover where it was restored',
  );
  assert.equal(
    sim.world.collides({ x: 3.1, y: 1.1, width: 0.2, height: 0.2 }),
    false,
    'the abandoned pre-death position is no longer solid',
  );
});
