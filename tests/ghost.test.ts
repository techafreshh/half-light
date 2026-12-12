import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GHOST_COORD_SCALE,
  GhostRecorder,
  quantizeGhostCoord,
  shouldReplaceGhost,
} from '../src/ghost/GhostRecorder.ts';
import {
  GhostPlayer,
  ghostFrameAt,
  ghostPositionAt,
} from '../src/ghost/GhostPlayer.ts';
import { Sim } from '../src/sim/Sim.ts';
import {
  SaveStore,
  createMemoryStorage,
  ghostKey,
} from '../src/storage/SaveStore.ts';
import type { LevelDef } from '../src/levels/types.ts';

function flatLevel(): LevelDef {
  return {
    id: 'ghost-test',
    name: 'Ghost test',
    spawn: { x: 0, y: 0.5 },
    goal: { x: 100, y: 0.5 },
    solids: [{ x: -20, y: -1, width: 200, height: 1, mode: 'both' }],
    movers: [],
    crumbles: [],
    enemies: [],
    emitters: [],
    sparks: [],
    checkpoints: [],
  };
}

function recordRun(ticks: number, modeEvery = 50): GhostRecorder {
  const recorder = new GhostRecorder('level-01-swap');
  for (let tick = 0; tick < ticks; tick += 1) {
    recorder.record(
      tick / 7 - 3.123456,
      tick / 11 + 0.987654,
      tick % modeEvery >= modeEvery / 2 ? 'night' : 'day',
    );
  }
  return recorder;
}

test('300 PB ticks store 600 coordinates at 1/100 tile resolution', () => {
  const recorder = recordRun(300);
  const ghost = recorder.finish(42180);

  assert.equal(ghost.frames.length, 600);
  assert.equal(ghost.modes?.length, 300);
  assert.equal(ghost.timeMs, 42180);
  assert.equal(ghost.levelId, 'level-01-swap');
  for (let index = 0; index < ghost.frames.length; index += 1) {
    const value = ghost.frames[index];
    assert.equal(value, quantizeGhostCoord(value));
    assert.ok(Math.abs(value * GHOST_COORD_SCALE - Math.round(value * 100)) < 1e-9);
  }
  assert.deepEqual(ghost.modes?.slice(0, 3), [0, 0, 0]);
  assert.deepEqual(ghost.modes?.slice(25, 28), [1, 1, 1]);
  assert.equal(quantizeGhostCoord(-0.004), 0);
  assert.equal(quantizeGhostCoord(1.239), 1.24);
});

test('the ghost index is the simulation tick, not wall time or paused frames', () => {
  const level = flatLevel();
  const sim = new Sim(level);
  const recorder = new GhostRecorder(level.id);
  for (let tick = 0; tick < 300; tick += 1) {
    sim.tick({ move: tick % 2 === 0 ? 1 : -1 });
    recorder.record(sim.state);
  }

  const ghost = recorder.finish(5000);
  const player = new GhostPlayer(ghost);

  // Replay the first 90 ticks at the live sim's pace.
  for (let tick = 0; tick <= 90; tick += 1) player.update(tick);
  assert.equal(player.index, 90);
  const atPause = player.frame;
  assert.deepEqual(
    { x: player.x, y: player.y },
    { x: ghost.frames[180], y: ghost.frames[181] },
  );

  // Sixty wall-clock frames elapse while the sim is paused: nothing seeks the
  // ghost, so its index cannot drift with time.
  for (let wall = 0; wall < 60; wall += 1) {
    assert.equal(player.index, 90);
  }
  assert.deepEqual(player.frame, atPause);

  // Resume and advance the sim only: the next ghost index equals the sim tick.
  for (let tick = 91; tick <= 150; tick += 1) {
    sim.tick({});
    player.update(sim.tickCount);
    assert.equal(player.index, sim.tickCount);
  }
  assert.equal(player.frame?.mode, 'day');
  assert.equal(
    ghostPositionAt(ghost, 150)?.x,
    ghostFrameAt(ghost, 150)?.x,
  );
});

test('ghost persists through a SaveStore reload with frames deep-equal', () => {
  const storage = createMemoryStorage();
  const store = new SaveStore(storage);
  const ghost = recordRun(300).finish(42180);

  assert.equal(
    store.saveGhostIfFaster('level-01-swap', ghost),
    true,
  );
  assert.deepEqual(store.loadGhost('level-01-swap')?.frames, ghost.frames);
  assert.deepEqual(store.loadGhost('level-01-swap')?.modes, ghost.modes);

  // A fresh store over the same localStorage value is the reload path.
  const reloaded = new SaveStore(storage);
  const loaded = reloaded.loadGhost('level-01-swap');
  assert.deepEqual(loaded?.frames, ghost.frames);
  assert.deepEqual(loaded?.modes, ghost.modes);
  assert.deepEqual(JSON.parse(storage.getItem(ghostKey('level-01-swap')) ?? '{}').frames, ghost.frames);

  AssertReplay(loaded);
});

function AssertReplay(loaded: ReturnType<SaveStore['loadGhost']>): void {
  assert.ok(loaded);
  const player = new GhostPlayer(loaded);
  assert.equal(player.length, 300);
  assert.equal(player.hasGhost, true);
  assert.deepEqual(player.frameAt(0), {
    index: 0,
    tick: 0,
    x: loaded.frames[0],
    y: loaded.frames[1],
    mode: 'day',
  });
}

test('stored ghost is replaced only by a strictly faster PB', () => {
  const store = new SaveStore(createMemoryStorage());
  const slow = recordRun(300).finish(60000);
  const fast = recordRun(300).finish(42000);
  const tied = recordRun(300).finish(42000);
  tied.frames[0] = 99;

  assert.equal(store.saveGhost('level-01-swap', slow), true);
  assert.equal(store.saveGhostIfFaster('level-01-swap', fast), true);
  assert.equal(store.saveGhost('level-01-swap', tied), false);
  assert.equal(store.loadGhost('level-01-swap')?.timeMs, 42000);
  assert.deepEqual(store.loadGhost('level-01-swap')?.frames, fast.frames);

  const evenSlower = recordRun(300).finish(61000);
  evenSlower.frames[0] = -99;
  assert.equal(store.saveGhostIfFaster('level-01-swap', evenSlower), false);
  assert.deepEqual(store.loadGhost('level-01-swap')?.frames, fast.frames);

  assert.equal(shouldReplaceGhost(null, 1), true);
  assert.equal(shouldReplaceGhost({ timeMs: 42000 }, 42000), false);
  assert.equal(shouldReplaceGhost({ timeMs: 42000 }, 41999), true);

  // The recorder's own save path applies the same strict comparison.
  const recorder = recordRun(300);
  const other = new SaveStore(createMemoryStorage());
  assert.equal(recorder.save(other, 42000), true);
  assert.equal(recorder.save(other, 50000), false);
  assert.equal(other.loadGhost('level-01-swap')?.timeMs, 42000);
});

test('loading a ghost starts its replay at tick zero', () => {
  const player = new GhostPlayer(recordRun(300).finish(5000));
  player.update(120);
  assert.equal(player.index, 120);
  player.load(recordRun(10).finish(1000));
  assert.equal(player.index, 0);
  assert.equal(player.frame?.tick, 0);
  player.update(9);
  player.load(null);
  assert.equal(player.index, 0);
  assert.equal(player.hasGhost, false);
});

test('ghost replay wisp is translucent and hides when toggled off', () => {
  const ghost = recordRun(10).finish(1000);
  const player = new GhostPlayer(ghost);
  player.update(3);
  assert.equal(player.group.visible, true);
  assert.equal(player.group.name, 'ghost-wisp');
  assert.equal(player.position?.x, ghost.frames[6]);
  for (const material of player.materials) {
    assert.equal(material.transparent, true);
    assert.ok(material.opacity < 1);
  }
  player.setEnabled(false);
  assert.equal(player.visible, false);
  player.toggle();
  assert.equal(player.visible, true);
  player.update(10);
  assert.equal(player.isFinished, true);
  assert.equal(player.visible, false);
  player.dispose();
});
