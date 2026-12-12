import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { goalDoorId, isDoorOpen, openDoor } from '../src/entities/Door.ts';
import { GOAL_HEIGHT, GOAL_WIDTH, goalRect } from '../src/entities/Goal.ts';
import { moverRect } from '../src/entities/Mover.ts';
import {
  LEVEL_01_SWAP,
  LEVEL_02_MOMENTUM,
  LEVEL_04_STALKER,
  LEVEL_06_CANNON,
  LEVEL_COUNT,
  LEVEL_DEFS,
  LEVEL_REGISTRY,
  LEVELS,
  getLevel,
  getLevelDef,
  getLevelEntry,
  isLevelUnlocked,
  level1Swap,
  level01Swap,
  level2Momentum,
  level02Momentum,
  level04Stalker,
  level4Stalker,
  level06Cannon,
  level6Cannon,
  nextLevelId,
} from '../src/levels/index.ts';
import { isLevelDef, type LevelDef } from '../src/levels/types.ts';
import { Game } from '../src/game/Game.ts';
import {
  DEATH_FREEZE_TICKS,
  FALL_OUT_DEPTH,
  RESPAWN_BUDGET_TICKS,
  Sim,
  fallOutY,
} from '../src/sim/Sim.ts';
import {
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  World,
  playerAabb,
} from '../src/sim/World.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import type { SimStatus } from '../src/sim/types.ts';

/** The Day wall's clearance: its left face minus half the player hitbox. */
const DAY_WALL_FACE = 4.4 - PLAYER_WIDTH / 2;

/**
 * Scripted Level 1 tape: hold right, swap once at the hint, and jump whenever
 * a wall stops the run. Records the frames that actually reached the goal so
 * the acceptance assertion can replay them on a fresh Sim.
 */
function recordGoalTape(level: LevelDef, swapEnabled = true): {
  tape: InputFrame[];
  reached: boolean;
} {
  const driver = new Sim(level);
  const tape: InputFrame[] = [];
  let swapped = false;
  let jumpHeldTicks = 0;
  for (let tick = 0; tick < 1800; tick += 1) {
    const player = driver.player;
    if (jumpHeldTicks > 0) jumpHeldTicks -= 1;
    const swapPressed = swapEnabled && !swapped && player.x >= 3;
    if (swapPressed) swapped = true;
    const jumpPressed =
      player.grounded && player.vx === 0 && player.x > 3 && jumpHeldTicks === 0;
    if (jumpPressed) jumpHeldTicks = 25;
    const frame: InputFrame = {
      move: 1,
      jumpPressed,
      jumpHeld: jumpHeldTicks > 0,
      swapPressed,
    };
    tape.push(frame);
    const events = driver.tick(frame);
    if (events.includes('GoalReached')) {
      return { tape, reached: true };
    }
  }
  return { tape, reached: false };
}

interface MomentumTape {
  tape: InputFrame[];
  reached: boolean;
}

/**
 * Scripted Level 2 line: run off the leading edge, jump, spend the apex on a
 * Night swap, land on the rewound platform, then jump right to the goal shelf.
 */
function recordMomentumTape(level: LevelDef): MomentumTape {
  const driver = new Sim(level);
  const tape: InputFrame[] = [];
  let jumpHeldTicks = 0;
  let firstJumpTick = -1;
  let swapped = false;
  let landedAfterSwap = false;
  let secondJump = false;

  for (let tick = 0; tick < 1200; tick += 1) {
    const player = driver.player;
    if (jumpHeldTicks > 0) jumpHeldTicks -= 1;
    let jumpPressed = false;
    let swapPressed = false;

    if (firstJumpTick < 0) {
      if (player.grounded && player.x > -1.6) {
        jumpPressed = true;
        jumpHeldTicks = 25;
        firstJumpTick = tick;
      }
    } else if (!swapped) {
      if (tick - firstJumpTick >= 16) {
        swapPressed = true;
        swapped = true;
      }
    } else if (landedAfterSwap && !secondJump && player.grounded) {
      jumpPressed = true;
      jumpHeldTicks = 25;
      secondJump = true;
    }

    const frame: InputFrame = {
      move: 1,
      jumpPressed,
      jumpHeld: jumpHeldTicks > 0,
      swapPressed,
    };
    tape.push(frame);
    const events = driver.tick(frame);
    if (events.includes('Landed') && swapped) landedAfterSwap = true;
    if (events.includes('GoalReached')) return { tape, reached: true };
  }
  return { tape, reached: false };
}

test('the level registry is ordered 1-10 with linear locks', () => {
  assert.equal(LEVEL_COUNT, 10);
  assert.equal(LEVELS, LEVEL_REGISTRY);
  assert.deepEqual(
    LEVEL_REGISTRY.map((entry) => entry.id),
    [
      'level-01-swap',
      'level-02-momentum',
      'level-03-the-elevator',
      'level-04-the-stalker',
      'level-05-the-bridge',
      'level-06-the-cannon',
      'level-07-the-window',
      'level-08-the-chain',
      'level-09-the-knot',
      'level-10-the-finale',
    ],
  );
  assert.deepEqual(
    LEVEL_REGISTRY.map((entry) => entry.level),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  );

  const first = getLevelEntry(1);
  assert.ok(first);
  assert.equal(first.id, 'level-01-swap');
  assert.equal(first.name, 'Swap');
  assert.equal(first.def, level01Swap);
  assert.equal(getLevelEntry('level-01-swap'), first);
  assert.equal(getLevel(1), first);
  assert.equal(getLevelDef(1), level01Swap);
  assert.equal(level1Swap, level01Swap);
  assert.equal(LEVEL_01_SWAP, level01Swap);

  const authoredLevels = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  for (const entry of LEVEL_REGISTRY) {
    assert.equal(
      entry.def === null,
      !authoredLevels.has(entry.level),
      `${entry.id} authored state`,
    );
  }
  assert.equal(getLevelDef(4), level04Stalker);
  assert.equal(getLevelDef('level-04-the-stalker'), level04Stalker);
  assert.equal(level4Stalker, level04Stalker);
  assert.equal(LEVEL_04_STALKER, level04Stalker);
  assert.equal(getLevelDef(6), level06Cannon);
  assert.equal(getLevelDef('level-06-the-cannon'), level06Cannon);
  assert.equal(level6Cannon, level06Cannon);
  assert.equal(LEVEL_06_CANNON, level06Cannon);
  assert.deepEqual(LEVEL_DEFS, LEVEL_REGISTRY.map((entry) => entry.def));
  assert.equal(getLevelEntry(0), null);
  assert.equal(getLevelEntry(11), null);
  assert.equal(getLevelEntry('level-99-missing'), null);
});

test('levels unlock linearly through the saved progress', () => {
  assert.equal(isLevelUnlocked(1, 1), true);
  assert.equal(isLevelUnlocked(2, 1), false);
  assert.equal(isLevelUnlocked(3, 1), false);
  for (let level = 1; level <= 3; level += 1) {
    assert.equal(isLevelUnlocked(level, 3), true);
    assert.equal(isLevelUnlocked(LEVEL_REGISTRY[level - 1].id, 3), true);
  }
  assert.equal(isLevelUnlocked(4, 3), false);
  assert.equal(isLevelUnlocked(10, 10), true);
  assert.equal(isLevelUnlocked(10, 99), true);
  assert.equal(isLevelUnlocked(1, 0), true, 'level 1 is always open');
  assert.equal(isLevelUnlocked(5, Number.NaN), false);

  assert.equal(nextLevelId(1), 'level-02-momentum');
  assert.equal(nextLevelId('level-01-swap'), 'level-02-momentum');
  assert.equal(nextLevelId(9), 'level-10-the-finale');
  assert.equal(nextLevelId(10), null);
  assert.equal(nextLevelId('missing'), null);
});

test('Game.next() follows the registry order at every level', () => {
  for (let index = 0; index < LEVEL_COUNT; index += 1) {
    const game = new Game({ initialState: 'complete', levelIndex: index });
    assert.equal(game.levelCount, LEVEL_COUNT);
    assert.equal(game.next(), true);
    const expected = nextLevelId(index + 1);
    if (expected === null) {
      assert.equal(game.state, 'epilogue', `level ${index + 1} ends the run`);
      continue;
    }
    assert.equal(game.state, 'playing', `level ${index + 1} must go on`);
    assert.equal(LEVEL_REGISTRY[game.levelIndex].id, expected);
  }
});

test('Level 1 carries the authored swap teaching data', () => {
  assert.equal(isLevelDef(level01Swap), true);
  assert.equal(level01Swap.id, 'level-01-swap');
  assert.equal(level01Swap.name, 'Swap');
  assert.equal(level01Swap.sparks.length, 3);
  assert.equal(level01Swap.checkpoints.length, 1);
  assert.ok(level01Swap.spawn.x < level01Swap.goal.x);

  assert.equal(level01Swap.hints?.length, 1);
  assert.equal(level01Swap.hints?.[0].text, 'SHIFT / X — swap');
  assert.equal(
    level01Swap.narrativeAfter,
    "The lamp went out a long time ago. You're what's left of it.",
  );
  assert.equal(
    level01Swap.solids.some((solid) => solid.mode === 'day'),
    true,
    'Level 1 needs a day-only solid',
  );
  assert.equal(
    level01Swap.solids.some((solid) => solid.mode === 'night'),
    true,
    'Level 1 needs a night-only solid',
  );
  for (const list of [
    level01Swap.movers,
    level01Swap.crumbles,
    level01Swap.enemies,
    level01Swap.emitters,
  ]) {
    assert.equal(list.length, 0);
  }
});

test('Level 2 carries the authored sliding-platform momentum data', () => {
  assert.equal(isLevelDef(level02Momentum), true);
  assert.equal(level02Momentum.id, 'level-02-momentum');
  assert.equal(level02Momentum.name, 'Momentum');
  assert.equal(level2Momentum, level02Momentum);
  assert.equal(LEVEL_02_MOMENTUM, level02Momentum);
  assert.equal(level02Momentum.sparks.length, 3);
  assert.ok(level02Momentum.checkpoints.length >= 1);
  assert.ok(level02Momentum.spawn.x < level02Momentum.goal.x);

  assert.equal(level02Momentum.movers.length, 1);
  const mover = level02Momentum.movers[0];
  assert.equal(mover.periodSeconds * 60, 240);
  assert.ok(mover.waypoints.length >= 2);
  assert.ok(
    mover.waypoints[1].x > mover.waypoints[0].x,
    'the platform slides right out of its starting position',
  );
  assert.equal(mover.waypoints[0].y, mover.waypoints[1].y);
  assert.equal(
    level02Momentum.hints?.[0].text,
    'Jump, then SHIFT / X in mid-air',
  );
  assert.equal(level02Momentum.crumbles.length, 0);
  assert.equal(level02Momentum.enemies.length, 0);
  assert.equal(level02Momentum.emitters.length, 0);
});

test('a scripted Level 2 tape swaps mid-air and reaches the goal', () => {
  const { tape, reached } = recordMomentumTape(level02Momentum);
  assert.equal(reached, true, 'the momentum tape must reach the goal');
  assert.ok(tape.length > 0 && tape.length < 1200);

  const sim = new Sim(level02Momentum);
  const moverDef = level02Momentum.movers[0];
  let swapTick = -1;
  let landingTick = -1;
  let moverXAtSwap = 0;
  let goalTick = -1;

  for (let tick = 0; tick < tape.length; tick += 1) {
    const wasGrounded = sim.player.grounded;
    const events = sim.tick(tape[tick]);

    if (events.includes('SwappedNight')) {
      assert.equal(wasGrounded, false, 'the swap happens in mid-air');
      assert.equal(sim.player.vx, 9, 'the swap keeps the run velocity');
      swapTick = tick;
      moverXAtSwap = sim.state.world.movers[0].x;
    }
    if (swapTick >= 0 && landingTick < 0 && events.includes('Landed')) {
      const mover = sim.state.world.movers[0];
      landingTick = tick;
      assert.ok(
        mover.x < moverXAtSwap,
        'Night rewinds the platform back under the jump arc',
      );
      assert.equal(sim.player.grounded, true);
      assert.ok(
        Math.abs(
          sim.player.y -
            (mover.y + moverDef.rect.height + PLAYER_HEIGHT / 2),
        ) < 1e-6,
        'the player lands on the mover top',
      );
      const platform = moverRect(moverDef, mover);
      const feet = playerAabb(sim.player);
      assert.ok(feet.x + feet.width > platform.x);
      assert.ok(feet.x < platform.x + platform.width);
    }
    if (events.includes('GoalReached') && goalTick < 0) goalTick = tick + 1;
  }

  assert.ok(swapTick >= 0, 'the tape contains the mid-air swap');
  assert.ok(landingTick > swapTick, 'the player lands after the swap');
  assert.equal(goalTick, tape.length, 'GoalReached lands on the final tape tick');
  assert.equal(sim.state.status, 'complete');
});

test('Day alone cannot reach the Level 2 goal', () => {
  const sim = new Sim(level02Momentum);
  let jumped = false;
  let jumpHeldTicks = 0;
  for (let tick = 0; tick < 600; tick += 1) {
    if (jumpHeldTicks > 0) jumpHeldTicks -= 1;
    const jumpPressed =
      !jumped && sim.player.grounded && sim.player.x > -1.6;
    if (jumpPressed) {
      jumped = true;
      jumpHeldTicks = 25;
    }
    const events = sim.tick({
      move: 1,
      jumpPressed,
      jumpHeld: jumpHeldTicks > 0 || jumpPressed,
      swapPressed: false,
    });
    assert.equal(events.includes('GoalReached'), false);
  }
  assert.equal(sim.mode, 'day');
  assert.equal(sim.state.status, 'playing');
});

test('a late Level 2 swap on a short jump hold still lands and finishes', () => {
  // Sloppier execution than the canonical tape: jump later off the edge,
  // hold the jump barely long enough for a full arc, and swap well after
  // the apex while falling. The rewound platform must still be under the arc.
  const sim = new Sim(level02Momentum);
  let jumpHeldTicks = 0;
  let firstJumpTick = -1;
  let swapped = false;
  let landedAfterSwap = false;
  let secondJump = false;
  let reached = false;
  for (let tick = 0; tick < 600; tick += 1) {
    const player = sim.player;
    if (jumpHeldTicks > 0) jumpHeldTicks -= 1;
    let jumpPressed = false;
    let swapPressed = false;
    if (firstJumpTick < 0) {
      if (player.grounded && player.x > -1.2) {
        jumpPressed = true;
        jumpHeldTicks = 10;
        firstJumpTick = tick;
      }
    } else if (!swapped) {
      if (tick - firstJumpTick >= 25) {
        swapPressed = true;
        swapped = true;
      }
    } else if (landedAfterSwap && !secondJump && player.grounded) {
      jumpPressed = true;
      jumpHeldTicks = 10;
      secondJump = true;
    }
    const events = sim.tick({
      move: 1,
      jumpPressed,
      jumpHeld: jumpHeldTicks > 0 || jumpPressed,
      swapPressed,
    });
    if (swapped && !landedAfterSwap && events.includes('Landed')) {
      landedAfterSwap = true;
    }
    if (events.includes('GoalReached')) {
      reached = true;
      break;
    }
  }
  assert.equal(swapped, true);
  assert.equal(landedAfterSwap, true, 'the late swap still lands on the platform');
  assert.equal(reached, true, 'the late-swap line reaches the goal');
});

test('a missed Level 2 platform falls out instead of stranding the run', () => {
  const sim = new Sim(level02Momentum);
  let died = false;
  for (let tick = 0; tick < 180; tick += 1) {
    if (sim.tick({ move: 1 }).includes('Died')) {
      died = true;
      break;
    }
  }
  assert.equal(died, true, 'the open pit must kill rather than trap');
  assert.ok(sim.player.y < -1, 'the player fell below the shelf tops');
});

test('a missed Level 2 jump dies and respawns at the checkpoint', () => {
  // The canonical momentum jump from the goal line, minus the swap: the arc
  // falls short of the platform and must hand the run back at the checkpoint.
  const sim = new Sim(level02Momentum);
  let jumpHeldTicks = 0;
  let jumped = false;
  let deathTick = -1;
  let groundedInPit = false;
  for (let tick = 0; tick < 300 && deathTick < 0; tick += 1) {
    if (jumpHeldTicks > 0) jumpHeldTicks -= 1;
    const jumpPressed =
      !jumped && sim.player.grounded && sim.player.x > -1.6;
    if (jumpPressed) {
      jumped = true;
      jumpHeldTicks = 25;
    }
    const events = sim.tick({
      move: 1,
      jumpPressed,
      jumpHeld: jumpHeldTicks > 0 || jumpPressed,
      swapPressed: false,
    });
    if (sim.player.grounded && sim.player.y < 0.4) groundedInPit = true;
    if (events.includes('Died')) deathTick = sim.tickCount;
  }
  assert.equal(jumped, true, 'the tape jumps off the pit edge');
  assert.notEqual(deathTick, -1, 'the missed platform falls out and dies');
  assert.equal(sim.state.status, 'dead');
  assert.equal(sim.state.persistent.deaths, 1);
  assert.equal(groundedInPit, false, 'nothing inside the pit span is standable');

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
  assert.deepEqual(sim.respawnPosition, level02Momentum.spawn);
  assert.deepEqual(
    { x: sim.player.x, y: sim.player.y },
    { x: level02Momentum.spawn.x, y: level02Momentum.spawn.y },
  );
  assert.equal(sim.player.grounded, true);
  assert.equal(sim.mode, 'day');
  assert.equal(sim.state.persistent.deaths, 1, 'death counter increments once');
});

test('a late Level 2 swap that falls below the platform still dies and respawns', () => {
  // Sloppier than the canonical line: the swap lands 45 ticks after the jump,
  // when the rewound platform no longer covers the fall, so the retry path is
  // the same death and checkpoint respawn rather than a stranding.
  const sim = new Sim(level02Momentum);
  let jumpHeldTicks = 0;
  let firstJumpTick = -1;
  let swapped = false;
  let deathTick = -1;
  for (let tick = 0; tick < 300 && deathTick < 0; tick += 1) {
    const player = sim.player;
    if (jumpHeldTicks > 0) jumpHeldTicks -= 1;
    let jumpPressed = false;
    let swapPressed = false;
    if (firstJumpTick < 0) {
      if (player.grounded && player.x > -1.6) {
        jumpPressed = true;
        jumpHeldTicks = 25;
        firstJumpTick = tick;
      }
    } else if (!swapped && tick - firstJumpTick >= 45) {
      swapPressed = true;
      swapped = true;
    }
    const events = sim.tick({
      move: 1,
      jumpPressed,
      jumpHeld: jumpHeldTicks > 0 || jumpPressed,
      swapPressed,
    });
    if (events.includes('Died')) deathTick = sim.tickCount;
  }
  assert.equal(swapped, true, 'the tape swaps after the platform has slid away');
  assert.notEqual(deathTick, -1, 'the late swap still falls out of the level');
  assert.equal(sim.state.persistent.deaths, 1);

  for (let tick = 0; tick < RESPAWN_BUDGET_TICKS; tick += 1) sim.tick({});
  assert.equal(sim.state.status, 'playing');
  assert.equal(sim.mode, 'day', 'respawn returns to the checkpoint mode');
  assert.deepEqual(
    { x: sim.player.x, y: sim.player.y },
    { x: level02Momentum.spawn.x, y: level02Momentum.spawn.y },
  );
  assert.equal(sim.player.grounded, true);
});

test('the Level 2 pit span has no standable floor', () => {
  for (const solid of level02Momentum.solids) {
    assert.ok(
      solid.y + solid.height >= 0,
      `solid at x=${solid.x} tops out at ${solid.y + solid.height}, below the shelf tops`,
    );
  }
  assert.equal(fallOutY(level02Momentum), -1 - FALL_OUT_DEPTH);
  const sim = new Sim(level02Momentum);
  // The lowest solid at y = -1 derives the kill plane at -9; a pit floor under
  // the span would move both numbers down together and out of the player's
  // retry path.
  assert.equal(sim.killPlane, -9);

  // The reported pit floor height is empty space in this geometry, so a body
  // dropped there keeps falling to the kill plane and respawns.
  sim.setPlayer({ x: 2, y: -5.5, vx: 0, vy: 0, grounded: false });
  let deathTick = -1;
  for (let tick = 0; tick < 120 && deathTick < 0; tick += 1) {
    if (sim.tick({}).includes('Died')) deathTick = sim.tickCount;
  }
  assert.notEqual(deathTick, -1, 'no floor holds the player at y = -5.5');
  assert.equal(sim.state.persistent.deaths, 1);

  for (let tick = 0; tick < RESPAWN_BUDGET_TICKS; tick += 1) sim.tick({});
  assert.equal(sim.state.status, 'playing');
  assert.deepEqual(
    { x: sim.player.x, y: sim.player.y },
    { x: level02Momentum.spawn.x, y: level02Momentum.spawn.y },
  );
});

test('the night-only ledge is solid in Night and intangible in Day', () => {
  const world = new World(level01Swap);
  const nightSolids = level01Swap.solids.filter(
    (solid) => solid.mode === 'night',
  );
  assert.ok(nightSolids.length >= 1);
  const ledge = nightSolids.reduce((top, solid) =>
    solid.y + solid.height > top.y + top.height ? solid : top,
  );

  assert.equal(world.isActive(ledge, 'night'), true);
  assert.equal(world.isActive(ledge, 'day'), false);
  const centreX = ledge.x + ledge.width / 2;
  const centreY = ledge.y + ledge.height / 2;
  assert.equal(world.solidAt(centreX, centreY, 'night'), true);
  assert.equal(world.solidAt(centreX, centreY, 'day'), false);
  assert.equal(
    world.collides(
      {
        x: centreX - 0.1,
        y: centreY - 0.1,
        width: 0.2,
        height: 0.2,
      },
      'night',
    ),
    true,
  );
  assert.equal(
    world.collides(
      {
        x: centreX - 0.1,
        y: centreY - 0.1,
        width: 0.2,
        height: 0.2,
      },
      'day',
    ),
    false,
  );

  const daySolid = level01Swap.solids.find((solid) => solid.mode === 'day');
  assert.ok(daySolid);
  assert.equal(world.isActive(daySolid, 'day'), true);
  assert.equal(world.isActive(daySolid, 'night'), false);
});

test('a scripted tape reaches the Level 1 goal in under 1800 ticks', () => {
  const { tape, reached } = recordGoalTape(level01Swap);
  assert.equal(reached, true, 'the recorded tape must reach the goal');
  assert.ok(tape.length > 0);
  assert.ok(
    tape.length < 1800,
    `tape length ${tape.length} must stay under 1800 ticks`,
  );

  const sim = new Sim(level01Swap);
  let goalTick = -1;
  for (let tick = 0; tick < tape.length; tick += 1) {
    const events = sim.tick(tape[tick]);
    if (events.includes('GoalReached') && goalTick < 0) goalTick = tick + 1;
    if (events.includes('DoorOpened')) {
      assert.ok(
        events.indexOf('DoorOpened') < events.indexOf('GoalReached'),
        'the door opens before the goal event',
      );
    }
  }
  assert.equal(goalTick, tape.length, 'GoalReached lands on the final tape tick');
  assert.equal(sim.state.status, 'complete');
  assert.equal(sim.mode, 'night');
  assert.deepEqual(sim.state.persistent.openedDoors, [
    goalDoorId('level-01-swap'),
  ]);
  assert.equal(isDoorOpen(sim.state, 'level-01-swap'), true);
  assert.equal(sim.state.persistent.timerTicks, tape.length);

  for (let tick = 0; tick < 10; tick += 1) {
    const after = sim.tick({});
    assert.equal(after.includes('GoalReached'), false, 'the goal fires once');
  }
  assert.equal(sim.state.persistent.openedDoors.length, 1);
});

test('Day alone cannot reach the Level 1 goal', () => {
  const { tape, reached } = recordGoalTape(level01Swap, false);
  assert.equal(reached, false);
  const sim = new Sim(level01Swap);
  for (const frame of tape) {
    sim.tick(frame);
  }
  assert.equal(sim.mode, 'day');
  assert.equal(sim.state.status, 'playing');
  assert.ok(
    sim.player.x <= DAY_WALL_FACE + 1e-9,
    `Day run stopped at the day wall, x=${sim.player.x}`,
  );
  assert.deepEqual(sim.state.persistent.openedDoors, []);
});

test('Sim owns the rewind ring and records Day into it', () => {
  const sim = new Sim(level01Swap);
  assert.equal(sim.rewindBuffer.capacity, 360);
  assert.equal(sim.buffer, sim.rewindBuffer);
  assert.equal(sim.rewindBuffer.headTick, 0);
  assert.equal(sim.rewindBuffer.size, 1);

  for (let tick = 0; tick < 30; tick += 1) sim.tick({ move: 1 });
  assert.equal(sim.rewindBuffer.headTick, sim.state.tick);
  assert.equal(sim.rewindBuffer.headTick, 30);

  const beforeNight = sim.player.x;
  const events = sim.tick({ move: 1, swapPressed: true });
  assert.ok(events.includes('SwappedNight'));
  for (let tick = 0; tick < 5; tick += 1) sim.tick({ move: 1 });
  assert.equal(sim.mode, 'night');
  assert.ok(
    sim.rewindBuffer.cursorTick < sim.rewindBuffer.headTick,
    'Night reads behind the Day write head',
  );
  assert.ok(sim.player.x > beforeNight, 'the player keeps moving forward');

  const assist = new Sim(level01Swap, { assist: true });
  assert.equal(assist.rewindBuffer.capacity, 600);
});

test('the goal hitbox matches the renderer 0.9 x 1.8 door', () => {
  const rect = goalRect(level01Swap);
  assert.equal(rect.width, GOAL_WIDTH);
  assert.equal(rect.height, GOAL_HEIGHT);
  assert.equal(GOAL_WIDTH, 0.9);
  assert.equal(GOAL_HEIGHT, 1.8);
  assert.equal(rect.x + rect.width / 2, level01Swap.goal.x);
  assert.equal(rect.y + rect.height / 2, level01Swap.goal.y);
  const platform = level01Swap.solids.find(
    (solid) =>
      Math.abs(solid.y + solid.height - rect.y) < 1e-9 &&
      level01Swap.goal.x >= solid.x &&
      level01Swap.goal.x <= solid.x + solid.width,
  );
  assert.ok(platform, 'the door must stand on a solid platform');
  assert.notEqual(platform.mode, 'night', 'the door platform also exists in Day');
});

test('Door helpers open a stable per-level id exactly once', () => {
  const sim = new Sim(level01Swap);
  assert.equal(goalDoorId('level-01-swap'), 'goal-door:level-01-swap');
  assert.equal(isDoorOpen(sim.state, 'level-01-swap'), false);
  assert.equal(openDoor(sim.state, 'level-01-swap'), true);
  assert.equal(openDoor(sim.state, 'level-01-swap'), false);
  assert.deepEqual(sim.state.persistent.openedDoors, [
    'goal-door:level-01-swap',
  ]);
  assert.equal(isDoorOpen(sim.state, 'level-01-swap'), true);
});

test('the complete screen ships Next, Grid and the stats slots', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('data-game-action="next">Next</button>'));
  assert.ok(html.includes('data-game-action="quit">Grid</button>'));
  for (const id of [
    'complete-stats',
    'complete-narrative',
    'level-hint',
    'screen-complete',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `index.html must contain #${id}`);
  }
  assert.ok(html.includes('data-screen="playing"'));
  assert.ok(html.includes('id="level-hint" class="level-hint"'));
});
