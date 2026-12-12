import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVEL_06_THE_CANNON,
  getLevelDef,
  level06Cannon,
} from '../src/levels/index.ts';
import { isLevelDef } from '../src/levels/types.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import { JUMP_APEX_TILES, PLAYER_HEIGHT } from '../src/sim/Player.ts';
import { Sim } from '../src/sim/Sim.ts';

const CANNON = level06Cannon.emitters[0];
const LANE_SPARK = level06Cannon.sparks[0];

/** Hold right until the goal; Level 6's ground route carries both layers. */
function recordRun(night: boolean): {
  tape: InputFrame[];
  reached: boolean;
  tick: number;
} {
  const sim = new Sim(level06Cannon);
  if (night) sim.setMode('night');
  const tape: InputFrame[] = [];
  for (let tick = 0; tick < 600; tick += 1) {
    const frame: InputFrame = {
      move: 1,
      jumpPressed: false,
      jumpHeld: false,
      swapPressed: false,
    };
    tape.push(frame);
    if (sim.tick(frame).includes('GoalReached')) {
      return { tape, reached: true, tick: tick + 1 };
    }
  }
  return { tape, reached: false, tick: -1 };
}

/** Jump from the ground onto the Night ledge, then jump into the bullet lane. */
function climbToBulletLane(): { maxY: number; reachedLane: boolean } {
  const sim = new Sim(level06Cannon);
  sim.setMode('night');
  sim.setPlayer({ x: -0.5, y: 0.5 });
  let jumpHeld = 0;
  let maxY = sim.player.y;
  let reachedLane = false;
  for (let tick = 0; tick < 240; tick += 1) {
    let move: InputFrame['move'] = 0;
    let jumpPressed = false;
    const onLedge = sim.player.grounded && sim.player.y > 1.9;
    if (tick === 0) {
      jumpPressed = true;
      jumpHeld = 20;
    }
    if (jumpHeld > 0) {
      jumpHeld -= 1;
      move = sim.player.x < 2.3 ? 1 : 0;
    } else if (onLedge) {
      jumpPressed = true;
      jumpHeld = 22;
    }
    sim.tick({ move, jumpPressed, jumpHeld: jumpHeld > 0 });
    maxY = Math.max(maxY, sim.player.y);
    if (
      Math.abs(sim.player.x - LANE_SPARK.x) < 0.6 &&
      Math.abs(sim.player.y - LANE_SPARK.y) < 0.6
    ) {
      reachedLane = true;
    }
  }
  return { maxY, reachedLane };
}

test('Level 6 is registered as the cannon level with a live emitter', () => {
  assert.equal(isLevelDef(level06Cannon), true);
  assert.equal(level06Cannon.id, 'level-06-the-cannon');
  assert.equal(level06Cannon.name, 'The cannon');
  assert.equal(getLevelDef(6), level06Cannon);
  assert.equal(LEVEL_06_THE_CANNON, level06Cannon);
  assert.equal(level06Cannon.emitters.length, 1);
  assert.deepEqual(CANNON.direction, { x: 1, y: 0 });
  assert.equal(CANNON.fireIntervalTicks, 60, 'one shot per second at 60 Hz');
  assert.equal(CANNON.projectileSpeed, 6);
  assert.notEqual(CANNON.mode, 'night', 'the cannon also fires in Day');
  assert.equal(level06Cannon.sparks.length, 3);
  assert.equal(level06Cannon.checkpoints.length, 1);
});

test('the lane spark sits on the cannon line with Night-only footing', () => {
  const laneSparks = level06Cannon.sparks.filter(
    (spark) =>
      Math.abs(spark.y - CANNON.position.y) < 1e-9 && spark.x > CANNON.position.x,
  );
  assert.ok(laneSparks.length >= 1, 'a spark must sit in the bullet lane');
  assert.ok(laneSparks.includes(LANE_SPARK));

  const ledge = level06Cannon.solids.find(
    (solid) =>
      solid.mode === 'night' &&
      solid.x <= LANE_SPARK.x &&
      solid.x + solid.width >= LANE_SPARK.x &&
      solid.y + solid.height < LANE_SPARK.y,
  );
  assert.ok(ledge, 'the lane needs Night-only footing below the spark');
  const ledgeTop = ledge.y + ledge.height;
  const standingCentre = ledgeTop + PLAYER_HEIGHT / 2;
  assert.ok(
    LANE_SPARK.y - standingCentre <= JUMP_APEX_TILES,
    'a jump from the Night ledge must reach the lane spark',
  );
});

test('the lane spark is reachable in Night but not from the Day ground', () => {
  const night = climbToBulletLane();
  assert.equal(night.reachedLane, true, 'the Night climb reaches the spark band');
  assert.ok(night.maxY > LANE_SPARK.y - 0.5);

  const day = new Sim(level06Cannon);
  day.setPlayer({ x: -0.5, y: 0.5 });
  let dayMaxY = day.player.y;
  for (let tick = 0; tick < 120; tick += 1) {
    const jumpPressed = tick === 0;
    day.tick({
      move: 1,
      jumpPressed,
      jumpHeld: tick < 20,
    });
    dayMaxY = Math.max(dayMaxY, day.player.y);
  }
  assert.ok(
    dayMaxY < LANE_SPARK.y - 0.5,
    `Day ground jump apogee ${dayMaxY} must stay out of the lane`,
  );
});

test('a scripted Level 6 tape reaches the goal headless in Day and Night', () => {
  for (const night of [false, true]) {
    const recorded = recordRun(night);
    assert.equal(recorded.reached, true, `run in ${night ? 'Night' : 'Day'}`);
    assert.ok(recorded.tape.length > 0);

    // Replaying the recorded frames on a fresh Sim must reproduce the goal.
    const replay = new Sim(level06Cannon);
    if (night) replay.setMode('night');
    let goalTick = -1;
    for (let tick = 0; tick < recorded.tape.length; tick += 1) {
      if (replay.tick(recorded.tape[tick]).includes('GoalReached')) {
        goalTick = tick + 1;
      }
    }
    assert.equal(goalTick, recorded.tick);
    assert.equal(replay.state.status, 'complete');
  }
});

test('Level 6 keeps its ground route clear of pits in both layers', () => {
  const ground = level06Cannon.solids.find(
    (solid) =>
      solid.mode === 'both' &&
      solid.y <= 0 &&
      solid.x <= level06Cannon.spawn.x &&
      solid.x + solid.width >= level06Cannon.goal.x,
  );
  assert.ok(ground, 'one both-mode floor spans spawn to goal');
  const ledge = level06Cannon.solids.find((solid) => solid.mode === 'night');
  assert.ok(ledge);
  assert.ok(
    ledge.y >= PLAYER_HEIGHT,
    'the Night ledge floats clear of a grounded player',
  );
});
