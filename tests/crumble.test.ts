import test from 'node:test';
import assert from 'node:assert/strict';
import { playerTouchesCheckpoint } from '../src/entities/Checkpoint.ts';
import {
  advanceCrumble,
  collapseTicks,
  createCrumbleState,
  createCrumbleStates,
  isCrumbleCollidable,
  restoreTicks,
  stepCrumble,
  updateCrumbles,
} from '../src/entities/Crumble.ts';
import type { CrumbleDef, LevelDef } from '../src/levels/types.ts';
import {
  LEVEL_05_BRIDGE,
  getLevelDef,
  getLevelEntry,
  level05Bridge,
  level5Bridge,
} from '../src/levels/index.ts';
import type { InputFrame } from '../src/input/InputFrame.ts';
import { RewindBuffer } from '../src/sim/RewindBuffer.ts';
import { Sim } from '../src/sim/Sim.ts';
import {
  createInitialPlayerState,
  type CrumbleState,
  type PlayerState,
  type RewindableState,
} from '../src/sim/types.ts';
import { PLAYER_HEIGHT, World } from '../src/sim/World.ts';

const bridge = level05Bridge.crumbles[0];
const bridgeTop = bridge.rect.y + bridge.rect.height;
const bridgeCenter = {
  x: bridge.rect.x + bridge.rect.width / 2,
  y: bridge.rect.y + bridge.rect.height / 2,
};

function playerOn(def: Pick<CrumbleDef, 'rect'>, offset = 0): PlayerState {
  return createInitialPlayerState({
    x: def.rect.x + def.rect.width / 2 + offset,
    y: def.rect.y + def.rect.height + PLAYER_HEIGHT / 2,
    grounded: true,
  });
}

function collidesWithBridge(world: World, mode: 'day' | 'night' = 'day'): boolean {
  return world.collides(
    {
      x: bridgeCenter.x - 0.1,
      y: bridgeCenter.y - 0.1,
      width: 0.2,
      height: 0.2,
    },
    mode,
  );
}

/**
 * Scripted Level 5 crossing: stand on the bridge until it collapses, swap to
 * Night for exactly 120 ticks, then run across the restored span. Recording
 * the frames lets the same tape be replayed on a fresh Sim.
 */
function recordBridgeTape(
  level: LevelDef,
  def: CrumbleDef,
): {
  tape: InputFrame[];
  reached: boolean;
  collapsed: boolean;
  restoredAfterNight: boolean;
} {
  const driver = new Sim(level);
  driver.setPlayer({ ...playerOn(def, 2), vx: 0, vy: 0 });
  const tape: InputFrame[] = [];
  let phase: 'day' | 'swap' | 'night' | 'cross' = 'day';
  let nightTicks = 0;
  let collapsed = false;
  let restoredAfterNight = false;

  for (let tick = 0; tick < 1200; tick += 1) {
    const crumble = driver.state.world.crumbles[0];
    if (phase === 'day' && crumble?.collapsed === true) {
      collapsed = true;
      phase = 'swap';
    }

    const frame: InputFrame = {
      move: phase === 'cross' ? 1 : 0,
      jumpPressed: false,
      jumpHeld: false,
      swapPressed: phase === 'swap',
    };
    if (phase === 'swap') {
      phase = 'night';
    } else if (phase === 'night') {
      nightTicks += 1;
      if (nightTicks >= 120) {
        restoredAfterNight =
          driver.state.world.crumbles[0]?.integrity === 1 &&
          driver.state.world.crumbles[0]?.collapsed === false &&
          driver.world.collides(
            {
              x: bridgeCenter.x - 0.1,
              y: bridgeCenter.y - 0.1,
              width: 0.2,
              height: 0.2,
            },
            'night',
          );
        phase = 'cross';
      }
    }

    tape.push(frame);
    const events = driver.tick(frame);
    if (events.includes('GoalReached')) {
      return { tape, reached: true, collapsed, restoredAfterNight };
    }
  }

  return { tape, reached: false, collapsed, restoredAfterNight };
}

function replayTape(
  level: LevelDef,
  def: CrumbleDef,
  tape: readonly InputFrame[],
): Sim {
  const sim = new Sim(level);
  sim.setPlayer({ ...playerOn(def, 2), vx: 0, vy: 0 });
  for (const frame of tape) {
    sim.tick(frame);
  }
  return sim;
}

test('a stepped bridge stays intact for 119 Day ticks then collapses to 0', () => {
  const sim = new Sim(level05Bridge);
  sim.setPlayer({ ...playerOn(bridge, 2), vx: 0, vy: 0 });

  assert.equal(collapseTicks(bridge), 120, 'a two-second delay is 120 ticks');
  assert.equal(bridge.collapseDelaySeconds, 2);

  for (let tick = 1; tick <= 119; tick += 1) {
    sim.tick({});
    const state = sim.state.world.crumbles[0];
    assert.equal(state.collapsed, false, `bridge intact after ${tick} ticks`);
    assert.ok(
      Math.abs(state.integrity - (1 - tick / 120)) < 1e-12 && state.integrity > 0,
      `integrity drains by tick ${tick}: ${state.integrity}`,
    );
    assert.equal(collidesWithBridge(sim.world), true);
  }

  sim.tick({});
  const state = sim.state.world.crumbles[0];
  assert.equal(state.integrity, 0);
  assert.equal(state.collapsed, true);
  assert.equal(isCrumbleCollidable(state), false);
  assert.equal(collidesWithBridge(sim.world), false);
  assert.equal(sim.world.solidAt(bridgeCenter.x, bridgeCenter.y, 'day'), false);
  assert.deepEqual(sim.world.dynamicSolids, []);
  assert.equal(sim.state.world.crumbles[0].integrity, 0);

  // Level 5's spawn is already on the bridge, so no setup input is needed for
  // the same 120-tick acceptance case.
  const fromSpawn = new Sim(level05Bridge);
  for (let tick = 0; tick < 120; tick += 1) fromSpawn.tick({});
  assert.equal(fromSpawn.state.world.crumbles[0].integrity, 0);
  assert.equal(fromSpawn.state.world.crumbles[0].collapsed, true);
  assert.equal(collidesWithBridge(fromSpawn.world), false);
});

test('Night restores the collapsed bridge to integrity 1 and the tape reaches the goal', () => {
  const { tape, reached, collapsed, restoredAfterNight } = recordBridgeTape(
    level05Bridge,
    bridge,
  );

  assert.equal(collapsed, true, 'the Day phase must witness the collapse');
  assert.equal(restoredAfterNight, true, '120 Night ticks restore integrity 1');
  assert.equal(reached, true, 'the recorded Level 5 tape reaches the goal');

  const replay = replayTape(level05Bridge, bridge, tape);
  assert.equal(replay.state.status, 'complete');
  assert.equal(replay.mode, 'night');
  assert.equal(replay.state.persistent.openedDoors.length, 1);
  assert.equal(replay.state.world.crumbles[0].integrity, 1);
  assert.equal(replay.state.world.crumbles[0].collapsed, false);
});

test('a Day-only run cannot cross Level 5', () => {
  const sim = new Sim(level05Bridge);
  const tape: InputFrame[] = [];
  let reached = false;
  let sawCollapse = false;
  let sawDeath = false;

  for (let tick = 0; tick < 600; tick += 1) {
    const frame: InputFrame = {
      move: 1,
      jumpPressed: false,
      jumpHeld: false,
      swapPressed: false,
    };
    tape.push(frame);
    const events = sim.tick(frame);
    if (sim.state.world.crumbles[0]?.collapsed) sawCollapse = true;
    if (events.includes('Died')) sawDeath = true;
    if (events.includes('GoalReached')) {
      reached = true;
      break;
    }
  }

  assert.equal(reached, false, 'Day alone must not reach the goal');
  assert.equal(sawCollapse, true, 'the bridge collapses on Day');
  assert.equal(sawDeath, true, 'falling with the bridge is fatal');
  assert.ok(sim.state.persistent.deaths > 0);
  assert.equal(sim.mode, 'day', 'the run never swaps to Night');
  assert.ok(tape.length > 0);
});

test('death respawns at the checkpoint with the recorded bridge intact', () => {
  const sim = new Sim(level05Bridge);
  sim.setPlayer({ ...playerOn(bridge, 2), vx: 0, vy: 0 });

  for (let tick = 0; tick < 120; tick += 1) sim.tick({});
  assert.equal(sim.state.world.crumbles[0].collapsed, true);
  assert.equal(collidesWithBridge(sim.world), false);

  // Fall out after the collapse: the checkpoint snapshot predates it, so the
  // respawn must restore both the crumble snapshot and its collision solid.
  sim.setPlayer({ x: 10, y: -20, vx: 0, vy: 0 });
  assert.ok(sim.tick({}).includes('Died'));
  for (let tick = 0; tick < 10; tick += 1) sim.tick({});
  assert.equal(sim.state.status, 'playing');
  assert.deepEqual(sim.respawnPosition, level05Bridge.spawn);
  assert.equal(sim.state.world.crumbles[0].collapsed, false);
  // The restored snapshot drains again from intact once play resumes on it.
  assert.ok(sim.state.world.crumbles[0].integrity > 0);
  assert.equal(collidesWithBridge(sim.world), true);
});

test('crumble snapshots replay 60 ticks deep-equal', () => {
  const def: CrumbleDef = {
    id: 'snapshot-bridge',
    rect: { x: 0, y: 0, width: 2, height: 0.3 },
    collapseDelaySeconds: 2,
  };
  const player = playerOn(def);
  const level = { crumbles: [def] };
  const world: RewindableState = {
    movers: [],
    crumbles: [createCrumbleState(def)],
    enemies: [],
    projectiles: [],
  };
  const buffer = new RewindBuffer();
  const expected = new Map<number, CrumbleState>();

  for (let tick = 1; tick <= 60; tick += 1) {
    updateCrumbles(world, level, player, 'day');
    buffer.record(world, tick);
    expected.set(tick, { ...world.crumbles[0] });
  }

  const replayed = buffer.readAt(30);
  for (let tick = 31; tick <= 60; tick += 1) {
    updateCrumbles(replayed, level, player, 'day');
  }
  assert.deepEqual(replayed.crumbles[0], expected.get(60));
  assert.deepEqual(replayed.crumbles[0], {
    id: 'snapshot-bridge',
    integrity: 0.5,
    collapsed: false,
    triggered: true,
    elapsedTicks: 60,
    goneTicks: 0,
  });

  const collapsed = buffer.readAt(1);
  for (let tick = 2; tick <= 121; tick += 1) {
    updateCrumbles(collapsed, level, player, 'day');
  }
  assert.deepEqual(collapsed.crumbles[0], {
    id: 'snapshot-bridge',
    integrity: 0,
    collapsed: true,
    triggered: true,
    elapsedTicks: 120,
    goneTicks: 0,
  });
});

test('Level 5 authors the collapsing bridge, the rewind hint and the locked line', () => {
  const entry = getLevelEntry(5);
  assert.ok(entry);
  assert.equal(entry.id, 'level-05-the-bridge');
  assert.equal(entry.name, 'The bridge');
  assert.equal(entry.def, level05Bridge);
  assert.equal(getLevelDef(5), level05Bridge);
  assert.equal(level5Bridge, level05Bridge);
  assert.equal(LEVEL_05_BRIDGE, level05Bridge);

  assert.equal(level05Bridge.id, 'level-05-the-bridge');
  assert.equal(level05Bridge.name, 'The bridge');
  assert.equal(level05Bridge.crumbles.length, 1);
  assert.equal(bridge.id, 'bridge');
  assert.equal(bridge.mode, 'both');
  assert.equal(bridge.collapseDelaySeconds, 2);
  assert.equal(restoreTicks(bridge), 0, 'the bridge only restores via Night');
  assert.ok(
    bridge.rect.width / 9 > bridge.collapseDelaySeconds,
    'the span takes longer to run than the collapse delay',
  );

  assert.equal(level05Bridge.sparks.length, 3);
  assert.ok(level05Bridge.checkpoints.length >= 1);
  assert.deepEqual(level05Bridge.checkpoints[0], level05Bridge.spawn);
  assert.ok(
    playerTouchesCheckpoint(
      createInitialPlayerState({ ...level05Bridge.spawn, grounded: true }),
      level05Bridge.checkpoints[0],
    ),
    'the spawn checkpoint activates from the opening box',
  );
  assert.equal(level05Bridge.hints?.length, 1);
  assert.match(level05Bridge.hints?.[0].text ?? '', /SHIFT \/ X/);
  assert.equal(
    level05Bridge.narrativeAfter,
    'The dark remembers backward. Something down there is eating the rest.',
  );
  assert.ok(
    level05Bridge.spawn.x >= bridge.rect.x &&
      level05Bridge.spawn.x < bridge.rect.x + bridge.rect.width,
    'the spawn steps onto the bridge at tick 0',
  );
  assert.ok(level05Bridge.goal.x > bridge.rect.x + bridge.rect.width);
});

test('the crumble entity is a delayed, mode-aware, rewindable solid', () => {
  const def: CrumbleDef = {
    id: 'test-crumble',
    rect: { x: 0, y: 0, width: 2, height: 0.3 },
    collapseDelaySeconds: 0.1,
    restoreDelaySeconds: 1,
  };
  const state = createCrumbleState(def);
  const player = playerOn(def);

  assert.equal(state.integrity, 1);
  assert.equal(state.collapsed, false);
  assert.equal(state.triggered, false);
  assert.equal(collapseTicks(def), 6);
  assert.equal(restoreTicks(def), 60);

  // Night never simulates forward; a restored snapshot owns the value.
  stepCrumble(state, def, player, 'night');
  assert.equal(state.triggered, false);
  assert.equal(state.elapsedTicks, 0);

  for (let tick = 1; tick <= 5; tick += 1) {
    stepCrumble(state, def, player, 'day');
    assert.equal(state.collapsed, false);
    assert.ok(Math.abs(state.integrity - (1 - tick / 6)) < 1e-12);
    assert.equal(isCrumbleCollidable(state), true);
  }
  stepCrumble(state, def, player, 'day');
  assert.equal(state.collapsed, true);
  assert.equal(state.integrity, 0);

  // Away from the player the bridge remains gone until the restore delay.
  for (let tick = 1; tick < 60; tick += 1) {
    stepCrumble(state, def, null, 'day');
  }
  assert.equal(state.collapsed, true);
  assert.equal(state.integrity, 0);
  stepCrumble(state, def, null, 'day');
  assert.equal(state.collapsed, false);
  assert.equal(state.integrity, 1);
  assert.equal(state.triggered, false);

  assert.equal(isCrumbleCollidable(state), true);
  state.integrity = 0;
  assert.equal(isCrumbleCollidable(state), false);
});

test('Night stepping a crumble directly restores integrity backward', () => {
  const def: CrumbleDef = {
    id: 'night-bridge',
    rect: { x: 0, y: 0, width: 2, height: 0.3 },
    collapseDelaySeconds: 2,
    mode: 'both',
  };
  const player = playerOn(def);
  const state = createCrumbleState(def);

  for (let tick = 0; tick < 120; tick += 1) stepCrumble(state, def, player, 'day');
  assert.deepEqual(state, {
    id: 'night-bridge',
    integrity: 0,
    collapsed: true,
    triggered: true,
    elapsedTicks: 120,
    goneTicks: 0,
  });

  // Halfway back through Night the countdown, and its integrity, are halfway.
  for (let tick = 0; tick < 60; tick += 1) {
    stepCrumble(state, def, player, 'night');
  }
  assert.equal(state.integrity, 0.5);
  assert.equal(state.collapsed, false);
  assert.equal(isCrumbleCollidable(state), true);

  for (let tick = 0; tick < 60; tick += 1) {
    stepCrumble(state, def, player, 'night');
  }
  assert.deepEqual(state, createCrumbleState(def));

  // The world-level helper takes the same Night path for direct callers.
  const world: RewindableState = {
    movers: [],
    crumbles: [createCrumbleState(def)],
    enemies: [],
    projectiles: [],
  };
  for (let tick = 0; tick < 120; tick += 1) {
    updateCrumbles(world, { crumbles: [def] }, player, 'day');
  }
  assert.equal(world.crumbles[0].collapsed, true);
  for (let tick = 0; tick < 120; tick += 1) {
    updateCrumbles(world, { crumbles: [def] }, player, 'night');
  }
  assert.deepEqual(world.crumbles[0], createCrumbleState(def));

  // A Day-only crumble does not exist in Night, so Night cannot restore it.
  const dayOnly: CrumbleState = {
    id: 'day-only',
    integrity: 0,
    collapsed: true,
    triggered: true,
    elapsedTicks: 120,
    goneTicks: 0,
  };
  stepCrumble(
    dayOnly,
    { ...def, id: 'day-only', mode: 'day' },
    player,
    'night',
  );
  assert.equal(dayOnly.collapsed, true);
  assert.equal(dayOnly.elapsedTicks, 120);
});

test('entity step accepts the mover-style argument spellings', () => {
  // Bare mode string as the third argument retraces in Night.
  const byMode = createCrumbleState(bridge);
  Object.assign(byMode, {
    integrity: 0,
    collapsed: true,
    triggered: true,
    elapsedTicks: 120,
  });
  stepCrumble(byMode, bridge, 'night');
  assert.equal(byMode.elapsedTicks, 119);
  assert.equal(byMode.collapsed, false);
  assert.ok(byMode.integrity > 0);

  // Signed tick counts through the advance alias drain and retrace.
  const byTicks = createCrumbleState(bridge);
  advanceCrumble(byTicks, bridge, playerOn(bridge), 'day', 60);
  assert.equal(byTicks.elapsedTicks, 60);
  assert.equal(byTicks.integrity, 0.5);
  advanceCrumble(byTicks, bridge, -60);
  assert.deepEqual(byTicks, createCrumbleState(bridge));

  // Options object carries player, mode, and tick count together.
  const byOptions = createCrumbleState(bridge);
  stepCrumble(byOptions, bridge, { player: playerOn(bridge), ticks: 120 });
  assert.equal(byOptions.integrity, 0);
  assert.equal(isCrumbleCollidable(byOptions), false);
  stepCrumble(byOptions, bridge, { mode: 'night', ticks: 120 });
  assert.deepEqual(byOptions, createCrumbleState(bridge));

  // The world helper accepts a bare defs array and an options object.
  const world: RewindableState = {
    movers: [],
    crumbles: createCrumbleStates([bridge]),
    enemies: [],
    projectiles: [],
  };
  updateCrumbles(world, [bridge], { player: playerOn(bridge), ticks: 120 });
  assert.equal(world.crumbles[0].integrity, 0);
  updateCrumbles(world, [bridge], { mode: 'night', ticks: 120 });
  assert.deepEqual(world.crumbles[0], createCrumbleState(bridge));
});

test('tick-spelled def delays resolve in fixed ticks', () => {
  const def = {
    ...bridge,
    collapseDelaySeconds: 9,
    collapseDelayTicks: 60,
  } as CrumbleDef & { collapseDelayTicks: number };
  assert.equal(collapseTicks(def), 60);
  const state = createCrumbleState(def);
  for (let tick = 0; tick < 60; tick += 1) {
    stepCrumble(state, def, playerOn(def));
  }
  assert.equal(state.integrity, 0);
  assert.equal(state.collapsed, true);
});

test('a World clone keeps the live crumble collision surface', () => {
  const sim = new Sim(level05Bridge);
  for (let tick = 0; tick < 120; tick += 1) sim.tick({});
  assert.equal(sim.state.world.crumbles[0].collapsed, true);
  assert.equal(collidesWithBridge(sim.world), false);

  const clone = new World(sim.world);

  assert.deepEqual(clone.dynamicSolids, []);
  assert.equal(collidesWithBridge(clone), false);
  // A clone can still return to the authored level-start bridge explicitly.
  clone.resetCrumbles();
  assert.equal(collidesWithBridge(clone), true);
});

test('a World clone copies live dynamic solids independently of the source', () => {
  const world = new World(level05Bridge);
  // The intact bridge solid the bare World starts with, moved live.
  world.dynamicSolids[0].x += 10;
  const sourceX = world.dynamicSolids[0].x;

  const clone = new World(world);

  assert.deepEqual(clone.dynamicSolids, world.dynamicSolids);
  assert.notEqual(clone.dynamicSolids, world.dynamicSolids);
  assert.notEqual(clone.dynamicSolids[0], world.dynamicSolids[0]);
  // Mutating either side's live solids after the copy leaves the other be.
  clone.dynamicSolids[0].x += 10;
  world.dynamicSolids[0].x += 10;
  assert.equal(clone.dynamicSolids[0].x, sourceX + 10);
  assert.equal(world.dynamicSolids[0].x, sourceX + 10);
});

test('a bare World collides with the intact bridge until refreshed', () => {
  const world = new World(level05Bridge);
  assert.equal(world.collides(bridge.rect), true);
  assert.equal(world.solidAt(bridge.rect.x + 1, bridgeTop - 0.1), true);
  world.setDynamicSolids([]);
  assert.equal(world.collides(bridge.rect), false);
  world.resetCrumbles();
  assert.equal(world.collides(bridge.rect), true);
});
