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
  MAX_FALL_SPEED,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  RUN_SPEED,
  SWAP_COOLDOWN_TICKS,
  Player,
  normalizeInput,
  stepPlayer,
} from '../src/sim/Player.ts';
import type { PlayerState } from '../src/sim/types.ts';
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

test('the default Sim is a grounded flat 60 Hz proving ground', () => {
  const sim = new Sim();
  assert.equal(sim.player.grounded, true);
  const startX = sim.player.x;
  for (let tick = 0; tick < 60; tick += 1) sim.tick({ move: 1 });
  const displacement = sim.player.x - startX;
  assert.ok(
    displacement >= 8.5 && displacement <= 9.5,
    `default sim displacement ${displacement} outside [8.5, 9.5]`,
  );
});

test('a player placed sunk into the floor still runs from its placement', () => {
  const sim = new Sim(createFlatLevel());
  // Bottom-left style placement: centre y = 0 is inside the floor (top y = 0).
  sim.setPlayer({ x: 0, y: 0, vx: 0, vy: 0, grounded: false });
  for (let tick = 0; tick < 60; tick += 1) sim.tick({ move: 1 });
  assert.ok(
    sim.player.x >= 8.5 && sim.player.x <= 9.5,
    `sunk start displacement ${sim.player.x} outside [8.5, 9.5]`,
  );
  assert.equal(sim.player.grounded, true);
  assert.ok(Math.abs(sim.player.y - PLAYER_HEIGHT / 2) < 1e-9);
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

test('jump cut applies after the press tick, not on it', () => {
  const apexOf = (laterHeld: boolean): number => {
    const sim = new Sim(createFlatLevel());
    const startY = sim.player.y;
    // Press frame from an idle template: jumpHeld starts false.
    sim.tick({ jumpPressed: true, jumpHeld: false });
    let apex = sim.player.y - startY;
    for (let tick = 0; tick < 90; tick += 1) {
      sim.tick(laterHeld ? { jumpHeld: true } : {});
      apex = Math.max(apex, sim.player.y - startY);
    }
    return apex;
  };
  assert.ok(Math.abs(apexOf(true) - JUMP_APEX_TILES) < 0.05);
  assert.ok(apexOf(false) < 1.5, 'a tap must stay a short hop');
});

test('coyote time accepts a jump 5 ticks after leaving a ledge', () => {
  const sim = ledgeSim();
  walkOffLedge(sim);
  for (let tick = 0; tick < 5; tick += 1) sim.tick({});
  const events = sim.tick({ jumpPressed: true, jumpHeld: true });
  assert.ok(events.includes('Jumped'));
  assert.ok(sim.player.vy > 0);
  assert.equal(COYOTE_TICKS, 6);
});

test('coyote time expires after the 6-tick window', () => {
  const sim = ledgeSim();
  walkOffLedge(sim);
  for (let tick = 0; tick < 6; tick += 1) sim.tick({});
  const events = sim.tick({ jumpPressed: true, jumpHeld: true });
  assert.equal(events.includes('Jumped'), false);
  assert.ok(sim.player.vy <= 0);
});

test('a jump does not re-arm coyote for a mid-air double jump', () => {
  const sim = new Sim(createFlatLevel());
  assert.ok(sim.tick({ jumpPressed: true, jumpHeld: true }).includes('Jumped'));
  const jumpVy = sim.player.vy;
  for (let tick = 0; tick < 5; tick += 1) {
    const events = sim.tick({ jumpPressed: true, jumpHeld: true });
    assert.equal(events.includes('Jumped'), false);
    assert.ok(sim.player.vy < jumpVy, 'second press must not reset upward speed');
  }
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

test('jump buffer covers its full 7-tick window and no longer', () => {
  const probe = new Sim(createFlatLevel());
  probe.setPlayer({ x: 0, y: 2, vy: 0, grounded: false });
  let landingTick = 0;
  while (!probe.player.grounded && landingTick < 120) {
    probe.tick({});
    landingTick += 1;
  }
  assert.ok(landingTick > 8 && landingTick < 120);

  const run = (ticksBeforePress: number): boolean => {
    const sim = new Sim(createFlatLevel());
    sim.setPlayer({ x: 0, y: 2, vy: 0, grounded: false });
    for (let tick = 0; tick < ticksBeforePress; tick += 1) sim.tick({});
    sim.tick({ jumpPressed: true, jumpHeld: true });
    let jumped = false;
    for (let tick = 0; tick < landingTick && !jumped; tick += 1) {
      jumped = sim.tick({ jumpHeld: true }).includes('Jumped');
    }
    return jumped;
  };

  // Press exactly 7 ticks before the landing tick: still inside the window.
  assert.equal(run(landingTick - 8), true);
  // One tick later than the window: the buffer has expired.
  assert.equal(run(landingTick - 9), false);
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

test('swap tick integrates position with the preserved velocity', () => {
  const sim = new Sim(createFlatLevel());
  sim.setPlayer({ x: 0, y: 5, vx: 3, vy: 4, grounded: false });
  sim.tick({ swapPressed: true });
  assert.equal(sim.player.vx, 3);
  assert.equal(sim.player.vy, 4);
  // Position travels with the preserved velocity, not an accel/gravity
  // modified one, so reported velocity and path agree on the swap tick.
  assert.ok(Math.abs(sim.player.x - 3 / 60) < 1e-9, `x=${sim.player.x}`);
  assert.ok(Math.abs(sim.player.y - (5 + 4 / 60)) < 1e-9, `y=${sim.player.y}`);
});

test('swap while standing still keeps the player grounded at rest', () => {
  const sim = new Sim(createFlatLevel());
  sim.tick({ swapPressed: true });
  assert.equal(sim.mode, 'night');
  assert.equal(sim.player.grounded, true);
  assert.equal(sim.player.vx, 0);
  assert.equal(sim.player.vy, 0);
  assert.ok(Math.abs(sim.player.x) < 1e-9);
  assert.ok(Math.abs(sim.player.y - PLAYER_HEIGHT / 2) < 1e-9);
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

test('a hand-set fall past terminal lands on the 1-tile floor', () => {
  // The issue repro: vy = -300 used to jump the whole floor in one tick.
  const sim = new Sim(createFlatLevel());
  sim.setPlayer({ vy: -300 });
  sim.tick({});
  assert.equal(sim.player.grounded, true);
  assert.equal(sim.player.vy, 0);
  assert.ok(
    Math.abs(sim.player.y - PLAYER_HEIGHT / 2) < 1e-9,
    `y=${sim.player.y} must be back on the floor`,
  );
});

test('a fall past terminal integrates at MAX_FALL_SPEED and never passes the floor', () => {
  const sim = new Sim(createFlatLevel());
  sim.setPlayer({ x: 0, y: 2, vy: -300, grounded: false });
  sim.tick({});
  assert.equal(sim.player.vy, -MAX_FALL_SPEED);
  assert.ok(Math.abs(sim.player.y - 1.5) < 1e-9, `y=${sim.player.y}`);
  assert.equal(sim.player.grounded, false);

  for (let tick = 0; tick < 10; tick += 1) {
    sim.tick({});
    assert.ok(
      sim.player.y >= PLAYER_HEIGHT / 2 - 1e-9,
      `tick ${tick} put the player below the floor at y=${sim.player.y}`,
    );
  }
  assert.equal(sim.player.grounded, true);
  assert.equal(sim.player.vy, 0);
  assert.ok(Math.abs(sim.player.y - PLAYER_HEIGHT / 2) < 1e-9);
});

test('moveAabb substepping stops a rush through a thin floor', () => {
  const world = new World({
    spawn: { x: 0, y: 0 },
    solids: [{ x: -5, y: -1, width: 10, height: 1, mode: 'both' }],
  });
  const body = { x: -PLAYER_WIDTH / 2, y: 0, width: PLAYER_WIDTH, height: PLAYER_HEIGHT };
  const result = world.moveAabb(body, 0, -3);
  assert.equal(result.grounded, true);
  assert.equal(result.hitY, true);
  assert.equal(body.y, 0);
});

test('moveAabb substepping stops a rush through a thin ceiling', () => {
  const world = new World({
    spawn: { x: 0, y: 0 },
    solids: [{ x: -5, y: 2, width: 10, height: 1, mode: 'both' }],
  });
  const body = { x: -PLAYER_WIDTH / 2, y: 0, width: PLAYER_WIDTH, height: PLAYER_HEIGHT };
  const result = world.moveAabb(body, 0, 3);
  assert.equal(result.ceiling, true);
  assert.equal(result.hitY, true);
  assert.equal(body.y, 1);
});

test('moveAabb substepping stops a rush through a thin wall', () => {
  const world = new World({
    spawn: { x: 0, y: 0 },
    solids: [{ x: 2, y: 0, width: 1, height: 3, mode: 'both' }],
  });
  const body = { x: -PLAYER_WIDTH / 2, y: 0, width: PLAYER_WIDTH, height: PLAYER_HEIGHT };
  const result = world.moveAabb(body, 5, 0);
  assert.equal(result.hitX, true);
  assert.ok(
    Math.abs(body.x - (2 - PLAYER_WIDTH)) < 1e-9,
    `body.x=${body.x} must sit against the wall face`,
  );
});

test('an extreme hand-set vx stops at a thin wall', () => {
  const level = createFlatLevel({
    width: 20,
    spawn: { x: -2, y: PLAYER_HEIGHT / 2 },
  });
  level.solids.push({ x: 1, y: 0, width: 0.5, height: 2, mode: 'both' });
  const sim = new Sim(level);
  sim.setPlayer({ x: -2, y: PLAYER_HEIGHT / 2, vx: 300, vy: 0, grounded: true });
  sim.tick({ move: 1 });
  assert.ok(
    sim.player.x + PLAYER_WIDTH / 2 <= 1 + 1e-9,
    `x=${sim.player.x} must not pass the wall`,
  );
  assert.equal(sim.player.vx, 0);
  assert.ok(Math.abs(sim.player.y - PLAYER_HEIGHT / 2) < 1e-9);
});

test('a swap tick with an extreme fall freezes onto the floor and settles next tick', () => {
  const sim = new Sim(createFlatLevel());
  sim.setPlayer({ x: 0, y: 5, vy: -300, grounded: false });
  sim.tick({ swapPressed: true });
  assert.equal(sim.mode, 'night');
  assert.equal(sim.player.grounded, true);
  assert.ok(
    Math.abs(sim.player.y - PLAYER_HEIGHT / 2) < 1e-9,
    `swap tick y=${sim.player.y} must land on the floor`,
  );

  sim.tick({});
  assert.equal(sim.player.vy, 0);
  assert.equal(sim.player.grounded, true);
  assert.ok(Math.abs(sim.player.y - PLAYER_HEIGHT / 2) < 1e-9);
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

test('standalone Player preserves velocity on swap and honours cooldown', () => {
  const player = new Player({ x: 0, y: 5, vx: 3, vy: 4, grounded: false });
  const events = player.tick({ swapPressed: true });
  assert.ok(events.includes('SwappedNight'));
  assert.equal(player.mode, 'night');
  assert.equal(player.state.vx, 3);
  assert.equal(player.state.vy, 4);

  for (let tick = 0; tick < 4; tick += 1) player.tick({ swapPressed: true });
  assert.equal(player.mode, 'night', 'swap inside cooldown must be ignored');

  const second = player.tick({ swapPressed: true });
  assert.ok(second.includes('SwappedDay'));
  assert.equal(player.mode, 'day');
});

test('standalone Player collides in the layer it swapped into, like Sim', () => {
  const level = createFlatLevel({
    width: 20,
    spawn: { x: 0, y: PLAYER_HEIGHT / 2 },
    mode: 'day',
  });
  const sim = new Sim(level);
  const player = new Player(
    { x: 0, y: PLAYER_HEIGHT / 2, grounded: true },
    level,
  );

  assert.ok(sim.tick({ swapPressed: true }).includes('SwappedNight'));
  assert.ok(player.tick({ swapPressed: true }).includes('SwappedNight'));
  assert.equal(player.mode, 'night');

  for (let tick = 0; tick < 10; tick += 1) {
    sim.tick({});
    player.tick({});
  }
  assert.equal(
    player.grounded,
    false,
    'day-only floor must not hold a night player',
  );
  assert.equal(player.grounded, sim.player.grounded);
  assert.equal(player.x, sim.player.x);
  assert.equal(player.y, sim.player.y);
  assert.equal(player.vx, sim.player.vx);
  assert.equal(player.vy, sim.player.vy);
});

test('Sim and standalone Player share the swap decision and cooldown', () => {
  const sim = new Sim(createFlatLevel());
  const player = new Player({ x: 0, y: PLAYER_HEIGHT / 2, grounded: true });
  // Six presses: the first swaps, the next four are inside the cooldown, the
  // sixth swaps back. Both paths must decide each tick identically.
  for (let tick = 0; tick < 6; tick += 1) {
    const input = { swapPressed: true };
    assert.deepEqual(player.tick(input), sim.tick(input));
    assert.equal(player.mode, sim.mode);
    assert.equal(player.state.swapCooldownTicks, sim.player.swapCooldownTicks);
  }
  assert.equal(player.mode, 'day');
});

test('standalone Player matches Sim for run distance and coyote jump', () => {
  const flat = new World(createFlatLevel());
  const runner = new Player({ x: 0, y: PLAYER_HEIGHT / 2, grounded: true });
  const startX = runner.state.x;
  for (let tick = 0; tick < 60; tick += 1) runner.tick({ move: 1 }, flat);
  const displacement = runner.state.x - startX;
  assert.ok(
    displacement >= 8.5 && displacement <= 9.5,
    `standalone displacement ${displacement} outside [8.5, 9.5]`,
  );
  assert.equal(runner.state.vx, RUN_SPEED);

  const world = ledgeSim().world;
  const jumper = new Player({ x: 3, y: PLAYER_HEIGHT / 2, grounded: true });
  let guard = 0;
  while (jumper.state.grounded && guard < 600) {
    jumper.tick({ move: 1 }, world);
    guard += 1;
  }
  assert.equal(jumper.state.grounded, false, 'player must leave the ledge');
  for (let tick = 0; tick < 5; tick += 1) jumper.tick({}, world);
  const events = jumper.tick({ jumpPressed: true, jumpHeld: true }, world);
  assert.ok(events.includes('Jumped'));
  assert.ok(jumper.state.vy > 0);
});

test('stepPlayer tolerates hand-built states missing tick counters', () => {
  const state = { x: 0, y: 5, vx: 3, vy: 4, grounded: false } as PlayerState;
  const result = stepPlayer(state, { swapPressed: true });
  assert.equal(result.swapped, true);
  assert.equal(result.jumped, false, 'missing counters must not phantom-jump');
  assert.equal(state.vx, 3);
  assert.equal(state.vy, 4);
  assert.equal(state.swapCooldownTicks, SWAP_COOLDOWN_TICKS);
});

test('direct stepPlayer preserves swap velocity and locks out 4 ticks', () => {
  const state: PlayerState = {
    x: 0,
    y: 5,
    vx: 3,
    vy: 4,
    grounded: false,
    facing: 1,
    coyoteTicks: 0,
    jumpBufferTicks: 0,
    swapCooldownTicks: 0,
  };
  assert.equal(stepPlayer(state, { swapPressed: true }).swapped, true);
  assert.equal(state.vx, 3);
  assert.equal(state.vy, 4);
  for (let tick = 0; tick < 4; tick += 1) {
    assert.equal(stepPlayer(state, { swapPressed: true }).swapped, false);
  }
  assert.equal(stepPlayer(state, { swapPressed: true }).swapped, true);
  assert.equal(SWAP_COOLDOWN_TICKS, 5);
});

test('normalizeInput accepts moveX/left/right/jump/swap aliases', () => {
  assert.deepEqual(normalizeInput({ moveX: 2 } as never), {
    move: 1,
    jumpPressed: false,
    jumpHeld: false,
    swapPressed: false,
  });
  assert.equal(normalizeInput({ left: true } as never).move, -1);
  assert.equal(normalizeInput({ right: true } as never).move, 1);
  assert.deepEqual(normalizeInput({ jump: true, swap: true } as never), {
    move: 0,
    jumpPressed: true,
    jumpHeld: true,
    swapPressed: true,
  });
  // Canonical fields still win over aliases.
  assert.equal(normalizeInput({ move: -1, right: true } as never).move, -1);
});

test('Sim.tick accepts a leading fixed step as well as a trailing one', () => {
  const leading = new Sim(createFlatLevel());
  const trailing = new Sim(createFlatLevel());
  for (let tick = 0; tick < 60; tick += 1) {
    leading.tick(1 / 60, { move: 1 });
    trailing.tick({ move: 1 }, 1 / 60);
  }
  assert.equal(leading.player.x, trailing.player.x);
  assert.equal(leading.player.vx, trailing.player.vx);
  assert.ok(leading.player.x >= 8.5 && leading.player.x <= 9.5);
});

test('Sim accepts flat player fields on its options object', () => {
  const sim = new Sim(createFlatLevel(), {
    x: 0,
    y: 5,
    vx: 3,
    vy: 4,
    grounded: false,
  } as never);
  assert.ok(sim.tick({ swapPressed: true }).includes('SwappedNight'));
  assert.equal(sim.player.vx, 3);
  assert.equal(sim.player.vy, 4);
});

test('stepPlayer and Player accept a plain level def as the world', () => {
  const level = createFlatLevel({ width: 20, spawn: { x: 0, y: PLAYER_HEIGHT / 2 } });
  // Floor ends at x = 5 so the player can walk off a real ledge.
  const ledge = { ...level, solids: [{ x: -10, y: -1, width: 15, height: 1, mode: 'both' as const }] };

  const state = { x: 0, y: PLAYER_HEIGHT / 2, vx: 0, vy: 0, grounded: true } as PlayerState;
  const startX = state.x;
  for (let tick = 0; tick < 60; tick += 1) stepPlayer(state, { move: 1 }, ledge);
  assert.ok(state.x - startX >= 8.5 && state.x - startX <= 9.5);

  const jitter = new Player({ x: 3, y: PLAYER_HEIGHT / 2, grounded: true }, ledge);
  let guard = 0;
  while (jitter.state.grounded && guard < 600) {
    jitter.tick({ move: 1 });
    guard += 1;
  }
  assert.equal(jitter.state.grounded, false, 'player must leave the ledge');
  for (let tick = 0; tick < 5; tick += 1) jitter.tick({ move: 1 });
  const events = jitter.tick({ jumpPressed: true, jumpHeld: true });
  assert.ok(events.includes('Jumped'));
  assert.ok(jitter.state.vy > 0);
});

test('Player delegates its body fields to the wrapped state', () => {
  const player = new Player({ x: 1, y: 2, vx: 3, vy: 4, grounded: false });
  assert.equal(player.x, 1);
  assert.equal(player.vy, 4);
  player.x = 0;
  player.y = 5;
  player.vx = 3;
  player.vy = 4;
  const events = player.tick({ swapPressed: true });
  assert.ok(events.includes('SwappedNight'));
  assert.equal(player.vx, 3);
  assert.equal(player.vy, 4);
  assert.equal(player.state.x, player.x);
});

test('Sim exposes getPlayerState/setPlayerState aliases', () => {
  const sim = new Sim(createFlatLevel());
  sim.setPlayerState({ x: 0, y: 5, vx: 3, vy: 4, grounded: false });
  assert.equal(sim.getPlayerState(), sim.getPlayer());
  assert.ok(sim.tick({ swapPressed: true }).includes('SwappedNight'));
  assert.equal(sim.player.vx, 3);
  assert.equal(sim.player.vy, 4);
});

test('the sim barrel exports the controller surface and tuning constants', async () => {
  const barrel = await import('../src/sim/index.ts');
  for (const name of [
    'Sim',
    'Player',
    'stepPlayer',
    'World',
    'createFlatLevel',
    'playerAabb',
    'PLAYER_WIDTH',
    'PLAYER_HEIGHT',
  ] as const) {
    assert.ok(name in barrel, `barrel must export ${name}`);
  }
  assert.equal(barrel.RUN_SPEED, 9);
  assert.equal(barrel.COYOTE_TICKS, 6);
  assert.equal(barrel.JUMP_BUFFER_TICKS, 7);
  assert.equal(barrel.SWAP_COOLDOWN_TICKS, 5);
  assert.ok(Math.abs(barrel.JUMP_APEX_TILES - 3.2) < 1e-9);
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
