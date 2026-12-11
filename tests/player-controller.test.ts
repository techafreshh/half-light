import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim } from '../src/sim/Sim.ts';
import {
  AIR_CONTROL,
  COYOTE_TICKS,
  FAST_FALL_GRAVITY,
  GRAVITY,
  JUMP_APEX_TILES,
  JUMP_BUFFER_TICKS,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  RUN_SPEED,
  SWAP_COOLDOWN_TICKS,
} from '../src/sim/Player.ts';
import {
  World,
  createFlatLevel,
} from '../src/sim/World.ts';

function ledgeSim(): Sim {
  const level = createFlatLevel({
    width: 20,
    spawn: { x: 3, y: PLAYER_HEIGHT / 2 },
  });
  // Floor ends at x = 5 so the player can walk off a real ledge.
  level.solids = [{ x: -10, y: -1, width: 15, height: 1, mode: 'both' }];
  return new Sim(level);
}

function walkOffLedge(sim: Sim): void {
  let guard = 0;
  while (sim.player.grounded && guard < 600) {
    sim.tick({ move: 1 });
    guard += 1;
  }
  assert.equal(sim.player.grounded, false, 'player must leave the ledge');
}

test('holding move for 60 ticks covers between 8.5 and 9.5 tiles', () => {
  const sim = new Sim(createFlatLevel());
  const startX = sim.player.x;
  for (let tick = 0; tick < 60; tick += 1) {
    sim.tick({ move: 1 });
  }
  const displacement = sim.player.x - startX;
  assert.ok(
    displacement >= 8.5 && displacement <= 9.5,
    `displacement ${displacement} outside [8.5, 9.5]`,
  );
  assert.equal(RUN_SPEED, 9);
  assert.equal(AIR_CONTROL, 0.7);
});

test('a held jump reaches the 3.2 tile apex; release cuts it short', () => {
  const held = new Sim(createFlatLevel());
  const startY = held.player.y;
  held.tick({ jumpPressed: true, jumpHeld: true });
  let heldApex = held.player.y - startY;
  for (let tick = 0; tick < 90; tick += 1) {
    held.tick({ jumpHeld: true });
    heldApex = Math.max(heldApex, held.player.y - startY);
  }
  assert.ok(
    Math.abs(heldApex - JUMP_APEX_TILES) < 0.05,
    `held apex ${heldApex} not near ${JUMP_APEX_TILES}`,
  );

  const cut = new Sim(createFlatLevel());
  const cutStartY = cut.player.y;
  cut.tick({ jumpPressed: true, jumpHeld: true });
  let cutApex = cut.player.y - cutStartY;
  for (let tick = 0; tick < 90; tick += 1) {
    cut.tick({ jumpHeld: false });
    cutApex = Math.max(cutApex, cut.player.y - cutStartY);
  }
  assert.ok(cutApex < heldApex - 1, 'release must shorten the jump');
  assert.ok(FAST_FALL_GRAVITY > GRAVITY, 'fall gravity must be stronger');
});

test('coyote time accepts a jump 5 ticks after leaving a ledge', () => {
  const sim = ledgeSim();
  walkOffLedge(sim);
  for (let tick = 0; tick < 4; tick += 1) sim.tick({});
  const events = sim.tick({ jumpPressed: true, jumpHeld: true });
  assert.ok(events.includes('Jumped'));
  assert.ok(sim.player.vy > 0);
  assert.equal(COYOTE_TICKS, 6);
});

test('coyote time expires after the 6-tick window', () => {
  const sim = ledgeSim();
  walkOffLedge(sim);
  for (let tick = 0; tick < 5; tick += 1) sim.tick({});
  const events = sim.tick({ jumpPressed: true, jumpHeld: true });
  assert.equal(events.includes('Jumped'), false);
  assert.ok(sim.player.vy <= 0);
});

test('a jump buffered 5 ticks before landing still fires', () => {
  const probe = new Sim(createFlatLevel());
  probe.setPlayer({ x: 0, y: 2, vy: 0, grounded: false });
  let landingTick = 0;
  while (!probe.player.grounded && landingTick < 120) {
    probe.tick({});
    landingTick += 1;
  }
  assert.ok(landingTick > 5 && landingTick < 120);

  const sim = new Sim(createFlatLevel());
  sim.setPlayer({ x: 0, y: 2, vy: 0, grounded: false });
  for (let tick = 0; tick < landingTick - 5; tick += 1) sim.tick({});
  sim.tick({ jumpPressed: true, jumpHeld: true });
  let jumped = false;
  for (let tick = 0; tick < 6 && !jumped; tick += 1) {
    jumped = sim.tick({ jumpHeld: true }).includes('Jumped');
  }
  assert.equal(jumped, true);
  assert.ok(sim.player.vy > 0);
  assert.equal(JUMP_BUFFER_TICKS, 7);
});

test('swap preserves velocity exactly and ignores a second swap for 4 ticks', () => {
  const sim = new Sim(createFlatLevel());
  sim.setPlayer({ x: 0, y: 5, vx: 3, vy: 4, grounded: false });

  const events = sim.tick({ swapPressed: true });
  assert.ok(events.includes('SwappedNight'));
  assert.equal(sim.mode, 'night');
  assert.equal(sim.player.vx, 3);
  assert.equal(sim.player.vy, 4);

  for (let tick = 0; tick < 4; tick += 1) sim.tick({ swapPressed: true });
  assert.equal(sim.mode, 'night', 'swap inside the cooldown must be ignored');

  const second = sim.tick({ swapPressed: true });
  assert.ok(second.includes('SwappedDay'));
  assert.equal(sim.mode, 'day');
  assert.equal(SWAP_COOLDOWN_TICKS, 5);
});

test('axis-separated AABB stops horizontal movement at a wall', () => {
  const level = createFlatLevel({
    width: 20,
    spawn: { x: -2, y: PLAYER_HEIGHT / 2 },
  });
  level.solids.push({ x: 1, y: 0, width: 0.5, height: 2, mode: 'both' });
  const sim = new Sim(level);
  for (let tick = 0; tick < 120; tick += 1) sim.tick({ move: 1 });
  assert.ok(
    sim.player.x + PLAYER_WIDTH / 2 <= 1 + 1e-9,
    'player right edge must not pass the wall',
  );
  assert.ok(sim.player.y > 0, 'wall collision must not sink the player');
});

test('mode-specific solids only collide in their layer', () => {
  const world = new World({
    spawn: { x: 0, y: 0 },
    solids: [
      { x: 0, y: 0, width: 1, height: 1, mode: 'day' },
      { x: 2, y: 0, width: 1, height: 1, mode: 'night' },
    ],
  });
  assert.equal(world.solidAt(0.5, 0.5, 'day'), true);
  assert.equal(world.solidAt(0.5, 0.5, 'night'), false);
  assert.equal(world.solidAt(2.5, 0.5, 'night'), true);
  assert.equal(world.getSolids('day').length, 1);
  assert.equal(world.getSolids('night').length, 1);
});

test('sim files never call Math.random', () => {
  for (const file of ['Sim.ts', 'Player.ts', 'World.ts']) {
    const source = readFileSync(
      new URL(`../src/sim/${file}`, import.meta.url),
      'utf8',
    );
    assert.equal(/Math\.random\s*\(/.test(source), false, `${file} is random`);
  }
});
