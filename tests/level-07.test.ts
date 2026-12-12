import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVEL_07_THE_WINDOW,
  LEVEL_07_WINDOW,
  getLevelDef,
  level07Window,
  level7Window,
} from '../src/levels/index.ts';
import { isLevelDef } from '../src/levels/types.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import {
  TRAIL_FRESH_COLOR,
  TRAIL_HOT_TICKS,
  TRAIL_MAX_AGE_TICKS,
  nightTrailStamp,
  trailAgeSeconds,
  trailAgeTicks,
  trailColorForAgeTicks,
  trailColorRgb,
} from '../src/render/Palette.ts';
import { RewindBuffer } from '../src/sim/RewindBuffer.ts';
import { Sim } from '../src/sim/Sim.ts';

const IDLE: InputFrame = {
  move: 0,
  jumpPressed: false,
  jumpHeld: false,
  swapPressed: false,
};
const RUN: InputFrame = { ...IDLE, move: 1 };

/** Red channel dominance as the acceptance samples it, in 0-255 units. */
function channelsForAgeTicks(ageTicks: number): { r: number; g: number; b: number } {
  const rgb = trailColorRgb(ageTicks / 60);
  return { r: rgb.r * 255, g: rgb.g * 255, b: rgb.b * 255 };
}

/**
 * Level 7 tape: run Day into the window's shutter until the 6 s ring is full,
 * swap to Night, then follow the rewound corridor to the door.
 */
function recordWindowTape(): {
  tape: InputFrame[];
  goalTick: number;
  ageAtGoal: number;
  blockedX: number;
} {
  const driver = new Sim(level07Window);
  const tape: InputFrame[] = [];
  let blockedX = driver.player.x;

  for (let tick = 0; tick < 420; tick += 1) {
    tape.push({ ...RUN });
    driver.tick(RUN);
    blockedX = driver.player.x;
  }
  assert.equal(driver.state.status, 'playing', 'Day alone stops at the shutter');
  assert.equal(driver.rewindBuffer.isFull, true);

  tape.push({ ...RUN, swapPressed: true });
  const swapped = driver.tick({ ...RUN, swapPressed: true });
  assert.ok(swapped.includes('SwappedNight'));

  for (let tick = 0; tick < 700; tick += 1) {
    tape.push({ ...RUN });
    const events = driver.tick(RUN);
    if (!events.includes('GoalReached')) continue;
    return {
      tape,
      goalTick: tape.length,
      ageAtGoal: driver.rewindBuffer.ageOf(driver.rewindBuffer.cursorTick),
      blockedX,
    };
  }
  return { tape, goalTick: -1, ageAtGoal: 0, blockedX };
}

test('Level 7 is the registered long window with mover, crumble and enemy', () => {
  assert.equal(isLevelDef(level07Window), true);
  assert.equal(level07Window.id, 'level-07-the-window');
  assert.equal(level07Window.name, 'The window');
  assert.equal(getLevelDef(7), level07Window);
  assert.equal(level7Window, level07Window);
  assert.equal(LEVEL_07_WINDOW, level07Window);
  assert.equal(LEVEL_07_THE_WINDOW, level07Window);

  assert.ok(
    level07Window.goal.x - level07Window.spawn.x >= 90,
    'the sightline spans the whole 6 s run',
  );
  assert.ok(level07Window.movers.length >= 1);
  assert.ok(level07Window.crumbles.length >= 1);
  assert.ok(level07Window.enemies.length >= 1);
  assert.equal(level07Window.sparks.length, 3);
  assert.ok(level07Window.checkpoints.length >= 1);

  const shutter = level07Window.solids.find((solid) => solid.mode === 'day');
  assert.ok(shutter, 'the Day-only shutter gates the long run');
  assert.ok(shutter.height > 3.2, 'the shutter is higher than a held jump');

  // The mover patrols just before the shutter without ever crossing it, so
  // its trail stays in frame at the gate and a jump at the wall can never
  // ride it into Day-bypass territory.
  const ferry = level07Window.movers[0];
  const ferryFarEdge = Math.max(
    ...ferry.waypoints.map((point) => point.x + ferry.rect.width),
  );
  assert.ok(ferryFarEdge <= shutter.x, 'the ferry never enters the shutter');
  assert.ok(
    level07Window.goal.x - shutter.x >= 45,
    'the Night leg from the shutter spans well over 300 ticks at run speed',
  );

  const hint = level07Window.hints?.[0]?.text.toLowerCase() ?? '';
  assert.match(hint, /history|history ages/);
  assert.match(hint, /red/);
  assert.match(hint, /6s/);
});

test('a 7 s Day run fills the 360-tick window and Night holds at its oldest floor', () => {
  const sim = new Sim(level07Window);
  for (let tick = 0; tick < 420; tick += 1) sim.tick(RUN);

  const buffer = sim.rewindBuffer;
  assert.equal(buffer.capacity, 360);
  assert.equal(buffer.headTick, 420);
  assert.equal(buffer.oldestTick, 61);
  assert.equal(buffer.size, 360);
  assert.equal(buffer.isFull, true);
  assert.equal(buffer.ageOf(), 359, 'the oldest retained frame is 359 ticks old');
  assert.equal(sim.ageOf(), buffer.ageOf(), 'the sim exposes the same ageOf');
  assert.equal(sim.ageOf(buffer.headTick), 0);

  const night = sim.tick({ ...IDLE, swapPressed: true });
  assert.ok(night.includes('SwappedNight'));
  for (let tick = 0; tick < 420; tick += 1) sim.tick(IDLE);

  assert.equal(buffer.oldestTick, 61);
  assert.equal(buffer.cursorTick, buffer.oldestTick);
  assert.equal(buffer.ageOf(buffer.cursorTick), 359);
  assert.equal(buffer.ageOf(), 359);
  assert.equal(sim.ageOf(), 359);
  assert.equal(sim.ageOf(buffer.cursorTick), 359);

  const held = sim.state.world;
  for (let tick = 0; tick < 10; tick += 1) sim.tick(IDLE);
  assert.deepEqual(sim.state.world, held, 'the world holds at the oldest frame');
  assert.equal(sim.mode, 'night');
  assert.equal(sim.state.status, 'playing');
});

test('the scripted Level 7 tape reaches the goal on 300+ ticks of history', () => {
  const { tape, goalTick, ageAtGoal, blockedX } = recordWindowTape();
  assert.ok(goalTick > 0, 'the tape must reach the goal');
  assert.ok(blockedX < 54, `the Day shutter blocks the run at x=${blockedX}`);
  assert.ok(goalTick > 420, 'the goal lands after the Day excursion and swap');
  assert.ok(
    ageAtGoal >= 330,
    `the Night return must reuse at least 300 history ticks with margin, got ${ageAtGoal}`,
  );

  const replay = new Sim(level07Window);
  let replayGoalTick = -1;
  for (let tick = 0; tick < tape.length; tick += 1) {
    if (replay.tick(tape[tick]).includes('GoalReached')) {
      replayGoalTick = tick + 1;
    }
  }
  assert.equal(replayGoalTick, goalTick, 'replay reaches the goal on the final tick');
  assert.equal(replay.state.status, 'complete');
  assert.equal(replay.mode, 'night');
});

test('swapping the moment the shutter stops the run still spends 300+ ticks', () => {
  const sim = new Sim(level07Window);
  let stableTicks = 0;
  let previousX = sim.player.x;
  let dayTicks = 0;
  for (let tick = 0; tick < 900; tick += 1) {
    sim.tick(RUN);
    dayTicks += 1;
    if (Math.abs(sim.player.x - previousX) < 1e-9) {
      stableTicks += 1;
      if (stableTicks >= 5) break;
    } else {
      stableTicks = 0;
    }
    previousX = sim.player.x;
  }
  assert.ok(dayTicks > 360, 'the Day excursion itself is longer than 6 s');
  assert.ok(sim.player.x < 54, 'the shutter stopped the Day run');

  assert.ok(
    sim.tick({ ...RUN, swapPressed: true }).includes('SwappedNight'),
  );
  let reached = false;
  for (let tick = 0; tick < 900; tick += 1) {
    if (sim.tick(RUN).includes('GoalReached')) {
      reached = true;
      break;
    }
  }
  assert.equal(reached, true);
  assert.ok(
    sim.rewindBuffer.ageOf(sim.rewindBuffer.cursorTick) >= 300,
    'an immediate swap still returns through 300+ ticks of history',
  );
});

test('the Level 7 enemy patrols in Day and retreats through Night history', () => {
  const sim = new Sim(level07Window);
  assert.equal(sim.state.world.enemies.length, 1);
  const start = { ...sim.state.world.enemies[0] };
  assert.equal(start.id, 'window-stalker');
  assert.deepEqual({ x: start.x, y: start.y }, level07Window.enemies[0].path[0]);

  for (let tick = 0; tick < 120; tick += 1) sim.tick(RUN);
  const dayEnemy = { ...sim.state.world.enemies[0] };
  assert.ok(dayEnemy.x > start.x + 3, 'the enemy patrols right in Day');

  assert.ok(sim.tick({ ...RUN, swapPressed: true }).includes('SwappedNight'));
  for (let tick = 0; tick < 60; tick += 1) sim.tick(RUN);
  const nightEnemy = { ...sim.state.world.enemies[0] };
  assert.ok(
    nightEnemy.x < dayEnemy.x - 1,
    'Night replays the patrol backward instead of advancing it',
  );
  // The lane stays above a floor run and a floor jump apex (top at 4.2).
  assert.ok(nightEnemy.y - 0.45 > 4.2, 'the floor route is never lethal');
  assert.equal(sim.state.persistent.deaths, 0);
});

test('Day alone cannot pass the Level 7 window', () => {
  const sim = new Sim(level07Window);
  for (let tick = 0; tick < 900; tick += 1) {
    const events = sim.tick(RUN);
    assert.equal(events.includes('GoalReached'), false);
  }
  assert.equal(sim.mode, 'day');
  assert.equal(sim.state.status, 'playing');
  assert.ok(sim.player.x < 54, `the shutter stops the Day run at x=${sim.player.x}`);
});

test('Night trail samples older than 300 ticks are red-dominant', () => {
  assert.equal(TRAIL_MAX_AGE_TICKS, 360);
  assert.equal(TRAIL_HOT_TICKS, 300);
  assert.equal(trailColorForAgeTicks(0), TRAIL_FRESH_COLOR);
  assert.equal(trailAgeTicks(420, 119), 301);
  assert.equal(trailAgeSeconds(420, 119), 301 / 60);
  assert.equal(nightTrailStamp(420, 301), 119);

  for (const ageTicks of [301, 330, TRAIL_MAX_AGE_TICKS - 1]) {
    const { r, g } = channelsForAgeTicks(ageTicks);
    assert.ok(r > 200, `age ${ageTicks}: red channel ${r} must exceed 200`);
    assert.ok(g < 100, `age ${ageTicks}: green channel ${g} must stay under 100`);
  }

  const fresh = channelsForAgeTicks(0);
  assert.ok(fresh.g > fresh.r, 'fresh history is mint, not red');
});

test('a default RewindBuffer is the same 360-tick window Level 7 fills', () => {
  const buffer = new RewindBuffer();
  assert.equal(buffer.capacity, TRAIL_MAX_AGE_TICKS);
});
