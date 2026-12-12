import test from 'node:test';
import assert from 'node:assert/strict';
import { collapseTicks, isCrumbleCollidable } from '../src/entities/Crumble.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import {
  LEVEL_08_CHAIN,
  LEVEL_08_THE_CHAIN,
  getLevelDef,
  getLevelEntry,
  level08Chain,
  level8Chain,
} from '../src/levels/index.ts';
import { isLevelDef } from '../src/levels/types.ts';
import { RESPAWN_BUDGET_TICKS } from '../src/sim/Sim.ts';
import { Sim } from '../src/sim/Sim.ts';
import { PLAYER_HEIGHT } from '../src/sim/World.ts';

const IDLE: InputFrame = {
  move: 0,
  jumpPressed: false,
  jumpHeld: false,
  swapPressed: false,
};
const RUN: InputFrame = { ...IDLE, move: 1 };

interface ChainStage {
  /** Ground x where the jump toward the next platform starts. */
  jumpAt: number;
  /** Airborne x where the wall ahead swaps away. */
  swapAt: number;
}

const CHAIN_STAGES: readonly ChainStage[] = [
  { jumpAt: 4.5, swapAt: 5.2 },
  { jumpAt: 12, swapAt: 13.1 },
  { jumpAt: 20, swapAt: 20.9 },
];

/**
 * Scripted Level 8 line: run the near shelf, then for each platform jump while
 * grounded and swap mid-air before the layer wall. The final jump is a plain
 * hop from the last platform to the far shelf, with no swap left to spend.
 */
function recordChainTape(): {
  tape: InputFrame[];
  swaps: number;
  goalTick: number;
} {
  const driver = new Sim(level08Chain);
  const tape: InputFrame[] = [];
  let stage = 0;
  let jumpHeldTicks = 0;
  let swaps = 0;
  let finalJumped = false;

  for (let tick = 0; tick < 900; tick += 1) {
    const player = driver.player;
    if (jumpHeldTicks > 0) jumpHeldTicks -= 1;
    let jumpPressed = false;
    let swapPressed = false;

    if (stage < CHAIN_STAGES.length) {
      const target = CHAIN_STAGES[stage];
      if (player.grounded && player.x >= target.jumpAt) {
        jumpPressed = true;
        jumpHeldTicks = 25;
      } else if (!player.grounded && player.x >= target.swapAt) {
        swapPressed = true;
        swaps += 1;
        stage += 1;
      }
    } else if (!finalJumped && player.grounded && player.x >= 28) {
      jumpPressed = true;
      jumpHeldTicks = 25;
      finalJumped = true;
    }

    const frame: InputFrame = {
      move: 1,
      jumpPressed,
      jumpHeld: jumpHeldTicks > 0,
      swapPressed,
    };
    tape.push(frame);
    if (driver.tick(frame).includes('GoalReached')) {
      return { tape, swaps, goalTick: tape.length };
    }
  }
  return { tape, swaps, goalTick: -1 };
}

test('Level 8 is the registered chain of three fast-shrinking platforms', () => {
  assert.equal(isLevelDef(level08Chain), true);
  assert.equal(level08Chain.id, 'level-08-the-chain');
  assert.equal(level08Chain.name, 'The chain');
  assert.equal(getLevelDef(8), level08Chain);
  assert.equal(getLevelEntry(8)?.id, 'level-08-the-chain');
  assert.equal(level8Chain, level08Chain);
  assert.equal(LEVEL_08_CHAIN, level08Chain);
  assert.equal(LEVEL_08_THE_CHAIN, level08Chain);

  assert.equal(level08Chain.crumbles.length, 3, 'three platforms, three swaps');
  for (const platform of level08Chain.crumbles) {
    assert.equal(collapseTicks(platform), 45, `${platform.id} collapses in 45 ticks`);
    assert.equal(platform.collapseDelaySeconds, 0.75);
    assert.equal(platform.mode, 'both');
  }

  const chasmStart = Math.min(
    ...level08Chain.crumbles.map((platform) => platform.rect.x),
  );
  assert.ok(level08Chain.checkpoints.length >= 2);
  for (const checkpoint of level08Chain.checkpoints) {
    assert.ok(
      checkpoint.x < chasmStart,
      `checkpoint at x=${checkpoint.x} sits before the chasm`,
    );
  }

  assert.equal(level08Chain.sparks.length, 3);
  const hintText = level08Chain.hints?.map((hint) => hint.text).join(' ') ?? '';
  assert.match(hintText, /SHIFT \/ X/);
  assert.match(hintText, /mid-air/i);
  assert.match(hintText, /three/i);
});

test('a stepped Level 8 platform is gone after exactly 45 ticks', () => {
  const sim = new Sim(level08Chain);
  const platform = level08Chain.crumbles[0];
  const top = platform.rect.y + platform.rect.height;
  const centreX = platform.rect.x + platform.rect.width / 2;
  sim.setPlayer({
    x: centreX,
    y: top + PLAYER_HEIGHT / 2,
    vx: 0,
    vy: 0,
    grounded: true,
  });

  for (let tick = 1; tick < 45; tick += 1) {
    sim.tick(IDLE);
    const state = sim.state.world.crumbles[0];
    assert.equal(state.collapsed, false, `platform intact after ${tick} ticks`);
    assert.ok(state.integrity > 0, `integrity still positive at tick ${tick}`);
    assert.equal(isCrumbleCollidable(state), true);
  }

  sim.tick(IDLE);
  const gone = sim.state.world.crumbles[0];
  assert.equal(gone.integrity, 0);
  assert.equal(gone.collapsed, true);
  assert.equal(isCrumbleCollidable(gone), false);
  assert.equal(sim.world.solidAt(centreX, top - 0.1, 'day'), false);
});

test('the scripted Level 8 tape makes three mid-air swaps and reaches the goal', () => {
  const { tape, swaps, goalTick } = recordChainTape();
  assert.equal(swaps, 3, 'the tape spends exactly three swaps');
  assert.ok(goalTick > 0, 'the tape reaches the goal');
  assert.ok(tape.length < 900);

  const replay = new Sim(level08Chain);
  let swapTicks = 0;
  let goalReplayTick = -1;
  for (let tick = 0; tick < tape.length; tick += 1) {
    const wasGrounded = replay.player.grounded;
    const events = replay.tick(tape[tick]);
    if (events.includes('SwappedNight') || events.includes('SwappedDay')) {
      swapTicks += 1;
      assert.equal(wasGrounded, false, 'every chain swap happens mid-air');
    }
    if (events.includes('GoalReached')) goalReplayTick = tick + 1;
  }

  assert.equal(swapTicks, 3);
  assert.equal(goalReplayTick, goalTick, 'replay reaches the goal on the same tick');
  assert.equal(goalReplayTick, tape.length);
  assert.equal(replay.state.status, 'complete');
  assert.equal(replay.state.persistent.deaths, 0);
});

test('a chasm fall respawns at the pre-chasm checkpoint inside 500 ms', () => {
  const sim = new Sim(level08Chain);
  for (let tick = 0; tick < 70; tick += 1) sim.tick(RUN);

  const lip = level08Chain.checkpoints[1];
  assert.deepEqual(sim.respawnPosition, lip);
  assert.equal(sim.state.persistent.activatedCheckpoints.length, 2);

  // Step into the gap between the near shelf and the first platform.
  sim.setPlayer({ x: 7.5, y: 0.5, vx: 0, vy: 0, grounded: false });
  let deathTick = -1;
  for (let tick = 0; tick < 120 && deathTick < 0; tick += 1) {
    if (sim.tick(IDLE).includes('Died')) deathTick = sim.tickCount;
  }
  assert.notEqual(deathTick, -1, 'the chasm fall is fatal');

  let respawnTick = -1;
  for (let tick = 0; tick < RESPAWN_BUDGET_TICKS; tick += 1) {
    sim.tick(IDLE);
    if (sim.state.status === 'playing') {
      respawnTick = sim.tickCount;
      break;
    }
  }
  assert.notEqual(respawnTick, -1, 'respawn happens inside the 500 ms budget');
  assert.ok(respawnTick - deathTick < RESPAWN_BUDGET_TICKS);
  assert.deepEqual(sim.respawnPosition, lip);
  assert.deepEqual(
    { x: sim.player.x, y: sim.player.y },
    { x: lip.x, y: lip.y },
  );
  assert.equal(sim.player.grounded, true);
});
