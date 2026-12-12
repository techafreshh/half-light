import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVEL_09_KNOT,
  LEVEL_09_THE_KNOT,
  getLevelDef,
  getLevelEntry,
  level09Knot,
  level9Knot,
} from '../src/levels/index.ts';
import { isLevelDef } from '../src/levels/types.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import { Sim } from '../src/sim/Sim.ts';
import {
  LOCKED_NARRATIVE_LINES,
  createCompleteCardView,
} from '../src/ui/CompleteCard.ts';

interface KnotTape {
  tape: InputFrame[];
  goalTick: number;
  swapTick: number;
  dayLowestLiftY: number;
  dayEnemyAtSwap: number;
  nightEnemyAfterSwap: number;
}

/**
 * Scripted Level 9 line: hold right through the lift descent and the first
 * half of the crumbling span, swap while still on it, then keep running to
 * the door. The swap is location-based so the tape records the level's own
 * geometry instead of a hard-coded tick count.
 */
function recordKnotTape(): KnotTape {
  const sim = new Sim(level09Knot);
  const tape: InputFrame[] = [];
  let swapTick = -1;
  let dayLowestLiftY = sim.state.world.movers[0].y;
  let dayEnemyAtSwap = sim.state.world.enemies[0].x;
  let nightEnemyAfterSwap = dayEnemyAtSwap;

  for (let tick = 0; tick < 900; tick += 1) {
    const swapPressed =
      swapTick < 0 && sim.mode === 'day' && sim.player.x >= 14;
    if (swapPressed) {
      swapTick = tick + 1;
      dayEnemyAtSwap = sim.state.world.enemies[0].x;
    }
    const frame: InputFrame = {
      move: 1,
      jumpPressed: false,
      jumpHeld: false,
      swapPressed,
    };
    tape.push(frame);
    const events = sim.tick(frame);
    if (sim.mode === 'day') {
      dayLowestLiftY = Math.min(dayLowestLiftY, sim.state.world.movers[0].y);
    } else if (swapTick >= 0 && tick + 1 === swapTick + 30) {
      nightEnemyAfterSwap = sim.state.world.enemies[0].x;
    }
    if (events.includes('GoalReached')) {
      return {
        tape,
        goalTick: tick + 1,
        swapTick,
        dayLowestLiftY,
        dayEnemyAtSwap,
        nightEnemyAfterSwap,
      };
    }
  }
  return {
    tape,
    goalTick: -1,
    swapTick,
    dayLowestLiftY,
    dayEnemyAtSwap,
    nightEnemyAfterSwap,
  };
}

test('Level 9 is the registered no-hints knot with lift, crumble and patrol', () => {
  assert.equal(isLevelDef(level09Knot), true);
  assert.equal(level09Knot.id, 'level-09-the-knot');
  assert.equal(level09Knot.name, 'The knot');
  assert.equal(getLevelDef(9), level09Knot);
  assert.equal(getLevelEntry(9)?.def, level09Knot);
  assert.equal(level9Knot, level09Knot);
  assert.equal(LEVEL_09_KNOT, level09Knot);
  assert.equal(LEVEL_09_THE_KNOT, level09Knot);

  assert.ok(
    level09Knot.hints === undefined || level09Knot.hints.length === 0,
    'the knot gives no hints',
  );
  assert.equal(level09Knot.hints?.length ?? 0, 0);
  assert.equal(level09Knot.movers.length, 1);
  assert.equal(level09Knot.crumbles.length, 1);
  assert.equal(level09Knot.enemies.length, 1);
  assert.equal(level09Knot.sparks.length, 3);

  const lift = level09Knot.movers[0];
  assert.equal(lift.waypoints[0].x, lift.waypoints[1].x, 'the lift is vertical');
  assert.ok(lift.waypoints[0].y > lift.waypoints[1].y, 'Day starts at the top');

  const bridge = level09Knot.crumbles[0];
  const ground = level09Knot.solids.find(
    (solid) =>
      solid.mode === 'both' &&
      solid.x + solid.width <= bridge.rect.x &&
      solid.y + solid.height === bridge.rect.y + bridge.rect.height,
  );
  assert.ok(ground, 'the crumble span continues the lower floor');

  const enemy = level09Knot.enemies[0];
  assert.ok(
    Math.max(...enemy.path.map((point) => point.x)) > level09Knot.goal.x,
    'the Day patrol starts beyond the door',
  );

  // One strict checkpoint at the spawn, shared by the retry loop.
  assert.equal(level09Knot.checkpoints.length, 1);
  assert.deepEqual(level09Knot.checkpoints[0], level09Knot.spawn);
});

test('a scripted Level 9 tape rides the lift, crosses the span and reaches the goal', () => {
  const recorded = recordKnotTape();
  assert.ok(recorded.goalTick > 0, 'the tape must reach the goal');
  assert.ok(recorded.swapTick > 0, 'the tape swaps to Night');
  assert.ok(
    recorded.dayLowestLiftY <= 0,
    'Day carries the lift to the bottom of its shaft',
  );
  assert.ok(
    recorded.dayEnemyAtSwap < level09Knot.enemies[0].path[0].x,
    'the Day patrol walks toward the player before the swap',
  );
  assert.ok(
    recorded.nightEnemyAfterSwap > recorded.dayEnemyAtSwap,
    'Night rewinds the patrol away from the run',
  );

  const replay = new Sim(level09Knot);
  let goalTick = -1;
  for (let tick = 0; tick < recorded.tape.length; tick += 1) {
    if (replay.tick(recorded.tape[tick]).includes('GoalReached')) {
      goalTick = tick + 1;
    }
  }
  assert.equal(goalTick, recorded.goalTick, 'the replay reaches the goal exactly');
  assert.equal(replay.state.status, 'complete');
  assert.equal(replay.mode, 'night');
  assert.equal(
    replay.state.world.crumbles[0].collapsed,
    false,
    'the Night return spends the crumbling span intact',
  );
});

test('Day alone cannot pass the Level 9 patrol to the door', () => {
  const sim = new Sim(level09Knot);
  let died = false;
  for (let tick = 0; tick < 600; tick += 1) {
    const events = sim.tick({ move: 1 });
    assert.equal(events.includes('GoalReached'), false);
    if (events.includes('Died')) {
      died = true;
      break;
    }
  }
  assert.equal(died, true, 'the Day patrol blocks a straight run');
  assert.equal(sim.mode, 'day');
});

test('completing Level 9 shows the locked past narrative line', () => {
  const locked = LOCKED_NARRATIVE_LINES['level-09-the-knot'];
  assert.equal(level09Knot.narrativeAfter, locked);
  assert.ok(level09Knot.narrativeAfter?.includes("It isn't part of the past."));

  const card = createCompleteCardView({
    timerTicks: 0,
    deaths: 0,
    sparks: 0,
    sparkTotal: level09Knot.sparks.length,
    narrativeAfter: level09Knot.narrativeAfter,
    levelId: level09Knot.id,
    levelName: level09Knot.name,
  });
  assert.ok(card.narrative.includes("It isn't part of the past."));
  assert.equal(card.narrative, locked);
});
