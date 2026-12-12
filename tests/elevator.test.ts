import test from 'node:test';
import assert from 'node:assert/strict';
import {
  carryPlayerWithMover,
  riderOnMover,
} from '../src/entities/Mover.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import {
  LEVEL_03_ELEVATOR,
  LEVEL_03_THE_ELEVATOR,
  getLevelDef,
  getLevelEntry,
  level03Elevator,
  level3Elevator,
} from '../src/levels/index.ts';
import { isLevelDef } from '../src/levels/types.ts';
import { Sim } from '../src/sim/Sim.ts';
import { PLAYER_HEIGHT } from '../src/sim/World.ts';

const lift = level03Elevator.movers[0];
const liftStart = lift.waypoints[0];
const liftEnd = lift.waypoints[1];
const liftHeight = lift.rect.height;
const spawnOnLift = liftStart.y + liftHeight + PLAYER_HEIGHT / 2;

/** The authored descent speed that the acceptance case names. */
function authoredDescentSpeed(): number {
  const distance = Math.abs(liftStart.y - liftEnd.y);
  return distance / (lift.periodSeconds / 2);
}

function playerOnLiftTop(sim: Sim): boolean {
  const mover = sim.state.world.movers[0];
  return (
    Math.abs(
      sim.player.y - (mover.y + liftHeight + PLAYER_HEIGHT / 2),
    ) < 1e-6
  );
}

/**
 * Scripted Level 3 line: stand on the lift while Day carries it down, swap at
 * the bottom, then hold right. Night rewinds the lift back up with the player
 * aboard; the right wall holds the run on the lift until the top exit opens.
 */
function recordElevatorTape(level = level03Elevator): {
  tape: InputFrame[];
  reached: boolean;
  dayDescent: number;
  nightAscent: number;
  stayedGrounded: boolean;
} {
  const sim = new Sim(level);
  const tape: InputFrame[] = [];
  const startY = sim.player.y;
  let lowestY = startY;
  let dayDescent = 0;
  let nightAscent = 0;
  let stayedGrounded = true;
  let swapped = false;

  for (let tick = 0; tick < 1200; tick += 1) {
    const frame: InputFrame = {
      move: tick > 150 ? 1 : 0,
      jumpPressed: false,
      jumpHeld: false,
      swapPressed: tick === 150,
    };
    tape.push(frame);
    const events = sim.tick(frame);
    if (sim.mode === 'day') {
      dayDescent = Math.max(dayDescent, startY - sim.player.y);
      lowestY = Math.min(lowestY, sim.player.y);
    } else if (swapped) {
      nightAscent = Math.max(nightAscent, sim.player.y - lowestY);
    }
    if (events.includes('SwappedNight')) swapped = true;
    // The only airborne moment is stepping off the lift onto the slightly lower
    // exit platform; while the rider is over the lift, it must stay grounded.
    const mover = sim.state.world.movers[0];
    const overLift =
      sim.player.x > mover.x && sim.player.x < mover.x + lift.rect.width;
    if (overLift && !sim.player.grounded) stayedGrounded = false;
    if (events.includes('GoalReached')) {
      return { tape, reached: true, dayDescent, nightAscent, stayedGrounded };
    }
  }
  return { tape, reached: false, dayDescent, nightAscent, stayedGrounded };
}

test('Level 3 is registered as an authored vertical elevator level', () => {
  assert.equal(isLevelDef(level03Elevator), true);
  assert.equal(level03Elevator.id, 'level-03-the-elevator');
  assert.equal(level03Elevator.name, 'The elevator');
  assert.equal(getLevelDef(3), level03Elevator);
  assert.equal(getLevelEntry(3)?.def, level03Elevator);
  assert.equal(level3Elevator, level03Elevator);
  assert.equal(LEVEL_03_ELEVATOR, level03Elevator);
  assert.equal(LEVEL_03_THE_ELEVATOR, level03Elevator);

  assert.equal(level03Elevator.movers.length, 1);
  assert.equal(lift.id, 'elevator');
  assert.equal(lift.mode, 'both');
  assert.equal(lift.waypoints.length, 2);
  assert.equal(lift.waypoints[0].x, lift.waypoints[1].x, 'the lift is vertical');
  assert.ok(
    lift.waypoints[0].y > lift.waypoints[1].y,
    'Day starts at the top and travels down',
  );
  assert.equal(authoredDescentSpeed(), 2);
  assert.ok(Math.abs(level03Elevator.spawn.y - spawnOnLift) < 1e-9);
  assert.ok(level03Elevator.spawn.x > lift.rect.x);
  assert.ok(level03Elevator.spawn.x < lift.rect.x + lift.rect.width);
  assert.ok(level03Elevator.goal.x > lift.rect.x + lift.rect.width);
  assert.equal(level03Elevator.sparks.length, 3);
  assert.deepEqual(level03Elevator.checkpoints[0], level03Elevator.spawn);
  assert.match(level03Elevator.hints?.[0].text ?? '', /SHIFT \/ X/);
});

test('a standing player rides a lift down 2 tiles in 60 ticks without falling through', () => {
  const sim = new Sim(level03Elevator);
  const startY = sim.player.y;
  assert.equal(sim.player.grounded, true);
  assert.ok(playerOnLiftTop(sim));

  for (let tick = 0; tick < 60; tick += 1) {
    sim.tick({});
    assert.equal(sim.player.grounded, true, `grounded on tick ${tick + 1}`);
    assert.ok(playerOnLiftTop(sim), `standing on the lift top at tick ${tick + 1}`);
  }

  const drop = startY - sim.player.y;
  assert.ok(drop >= 1.8 && drop <= 2.2, `player dropped ${drop} tiles`);
  assert.ok(
    Math.abs(sim.state.world.movers[0].y - (liftStart.y - 2)) < 1e-9,
    'the lift itself advanced exactly 2 tiles in Day',
  );
});

test('Night rewinds the lift upward with the rider still grounded', () => {
  const sim = new Sim(level03Elevator);
  for (let tick = 0; tick < 120; tick += 1) sim.tick({});
  const lowY = sim.player.y;
  const lowPhase = sim.state.world.movers[0].phaseTicks;

  assert.ok(lowY < spawnOnLift - 3.5);
  const events = sim.tick({ swapPressed: true });
  assert.ok(events.includes('SwappedNight'));
  assert.equal(sim.mode, 'night');

  for (let tick = 0; tick < 60; tick += 1) {
    sim.tick({});
    assert.equal(sim.player.grounded, true, `grounded in Night tick ${tick + 1}`);
    assert.ok(playerOnLiftTop(sim), `standing on the lift top in Night tick ${tick + 1}`);
  }

  const climb = sim.player.y - lowY;
  assert.ok(climb >= 1.8 && climb <= 2.2, `player climbed ${climb} tiles`);
  assert.ok((sim.state.world.movers[0].phaseTicks ?? 0) < (lowPhase ?? 0));
});

test('Mover carry helpers move a rider by the platform delta on both axes', () => {
  const rider = {
    x: lift.rect.x + 0.5,
    y: liftStart.y + liftHeight,
    width: 0.7,
    height: 1,
    grounded: true,
  };
  assert.equal(riderOnMover(rider, lift, liftStart), true);
  assert.equal(
    riderOnMover({ ...rider, grounded: false }, lift, liftStart),
    false,
  );
  assert.equal(
    riderOnMover({ ...rider, y: rider.y + 0.2 }, lift, liftStart),
    false,
  );

  const player = { x: 1, y: 5 };
  carryPlayerWithMover(player, { x: -1, y: 8 }, { x: -1, y: 7.8 });
  assert.deepEqual(player, { x: 1, y: 4.8 });
  carryPlayerWithMover(player, { x: 0, y: 3 }, { x: 0.5, y: 3 });
  assert.deepEqual(player, { x: 1.5, y: 4.8 });
});

test('a scripted Level 3 tape rides down in Day and back up in Night to the goal', () => {
  const { tape, reached, dayDescent, nightAscent, stayedGrounded } =
    recordElevatorTape();

  assert.equal(reached, true, 'the elevator tape must reach the goal');
  assert.ok(dayDescent > 3, 'the Day phase actually rides the lift down');
  assert.ok(nightAscent > 3, 'the Night phase rewinds the lift back up');
  assert.equal(stayedGrounded, true, 'the rider stays grounded every tick');
  assert.ok(tape.length > 150 && tape.length < 1200);

  const replay = new Sim(level03Elevator);
  let goalTick = -1;
  for (let tick = 0; tick < tape.length; tick += 1) {
    const events = replay.tick(tape[tick]);
    if (events.includes('GoalReached') && goalTick < 0) goalTick = tick + 1;
  }
  assert.equal(goalTick, tape.length, 'GoalReached lands on the final tape tick');
  assert.equal(replay.state.status, 'complete');
  assert.equal(replay.mode, 'night');
});

test('Day alone cannot leave the elevator shaft or reach the Level 3 goal', () => {
  const sim = new Sim(level03Elevator);
  for (let tick = 0; tick < 800; tick += 1) {
    const events = sim.tick({ move: 1 });
    assert.equal(events.includes('GoalReached'), false);
  }
  assert.equal(sim.mode, 'day');
  assert.equal(sim.state.status, 'playing');
  assert.ok(
    sim.player.x <= lift.rect.x + lift.rect.width,
    `the Day blocker held the run inside the shaft, x=${sim.player.x}`,
  );
});

test('Night lift position resumed to Day truncates the abandoned future', () => {
  const sim = new Sim(level03Elevator);
  for (let tick = 0; tick < 120; tick += 1) sim.tick({});
  assert.equal(sim.rewindBuffer.headTick, 120);

  sim.setMode('night');
  for (let tick = 0; tick < 30; tick += 1) sim.tick({});
  const nightPhase = sim.state.world.movers[0].phaseTicks;
  const resumeTick = sim.rewindBuffer.cursorTick;
  assert.equal(resumeTick, 90);
  assert.equal(sim.rewindBuffer.hasTick(120), true);

  const events = sim.tick({ swapPressed: true });
  assert.ok(events.includes('SwappedDay'));
  assert.equal(sim.mode, 'day');
  assert.equal(sim.rewindBuffer.headTick, resumeTick + 1);
  assert.equal(sim.state.world.movers[0].phaseTicks, (nightPhase ?? 0) + 1);
  assert.equal(sim.rewindBuffer.hasTick(resumeTick + 1), true);
  assert.equal(sim.rewindBuffer.hasTick(resumeTick + 2), false);
  assert.equal(sim.rewindBuffer.hasTick(120), false);

  for (let tick = 0; tick < 10; tick += 1) sim.tick({});
  assert.equal(sim.rewindBuffer.headTick, resumeTick + 11);
  assert.equal(sim.rewindBuffer.hasTick(120), false, 'the old branch never returns');
});
