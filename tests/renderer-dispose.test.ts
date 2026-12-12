import test from 'node:test';
import assert from 'node:assert/strict';
import { Mesh, Scene, type Material } from 'three';
import {
  Renderer,
  rendererOwnsGhostPlayer,
} from '../src/render/Renderer.ts';
import { GhostPlayer } from '../src/ghost/GhostPlayer.ts';
import type { GhostData } from '../src/storage/SaveStore.ts';

function disposeRecorder(name: string, log: string[]) {
  return {
    dispose(): void {
      log.push(name);
    },
  };
}

/**
 * `Renderer.dispose` is pure resource teardown, so it can be exercised without
 * a WebGL context: populate the fields it owns and call it on the prototype.
 */
function headlessRenderer(ghostPlayer: GhostPlayer, ownsGhostPlayer: boolean) {
  const log: string[] = [];
  const renderer = Object.create(Renderer.prototype) as Renderer;
  Object.assign(renderer as unknown as Record<string, unknown>, {
    scene: new Scene(),
    staticEntries: [],
    moverVisuals: new Map(),
    crumbleVisuals: new Map(),
    enemyVisuals: new Map(),
    chaserVisuals: new Map(),
    projectileVisuals: new Map(),
    sparkVisuals: new Map(),
    checkpointVisuals: new Map(),
    trailGeometry: disposeRecorder('trailGeometry', log),
    trailMaterial: disposeRecorder('trailMaterial', log),
    wisp: disposeRecorder('wisp', log),
    ghostPlayer,
    ownsGhostPlayer,
    postFx: disposeRecorder('postFx', log),
    three: disposeRecorder('three', log),
  });
  return { renderer, log };
}

function watchGhostResources(ghostPlayer: GhostPlayer): {
  materials: number;
  geometries: number;
} {
  const disposed = { materials: 0, geometries: 0 };
  for (const child of ghostPlayer.group.children) {
    if (!(child instanceof Mesh)) continue;
    child.geometry.addEventListener('dispose', () => {
      disposed.geometries += 1;
    });
    const material = child.material as Material | Material[];
    for (const entry of Array.isArray(material) ? material : [material]) {
      entry.addEventListener('dispose', () => {
        disposed.materials += 1;
      });
    }
  }
  return disposed;
}

const ghostData: GhostData = {
  levelId: 'renderer-dispose',
  timeMs: 1000,
  assist: false,
  frames: [0, 0, 1, 0, 2, 0],
  modes: [0, 0, 0],
};

test('only a ghost player the renderer constructs is renderer-owned', () => {
  const shared = new GhostPlayer();
  assert.equal(rendererOwnsGhostPlayer({}), true);
  assert.equal(rendererOwnsGhostPlayer({ ghostPlayer: shared }), false);
  shared.dispose();
});

test('disposing a renderer tears down the ghost player it constructed', () => {
  const ghostPlayer = new GhostPlayer(ghostData);
  const disposed = watchGhostResources(ghostPlayer);
  const { renderer, log } = headlessRenderer(ghostPlayer, true);
  renderer.scene.add(ghostPlayer.group);

  renderer.dispose();

  assert.deepEqual(log, [
    'trailGeometry',
    'trailMaterial',
    'wisp',
    'postFx',
    'three',
  ]);
  assert.equal(ghostPlayer.group.children.length, 0);
  assert.equal(ghostPlayer.group.parent, null);
  assert.ok(disposed.materials > 0);
  assert.ok(disposed.geometries > 0);
});

test('disposing a renderer leaves a caller-owned ghost player usable', () => {
  const ghostPlayer = new GhostPlayer(ghostData);
  const disposed = watchGhostResources(ghostPlayer);
  const { renderer, log } = headlessRenderer(ghostPlayer, false);
  renderer.scene.add(ghostPlayer.group);
  const meshes = ghostPlayer.group.children.length;

  renderer.dispose();

  // The renderer still releases everything it owns.
  assert.deepEqual(log, [
    'trailGeometry',
    'trailMaterial',
    'wisp',
    'postFx',
    'three',
  ]);
  // The shared player is detached from the disposed scene but keeps its
  // GL resources and replay state for its owner (main.ts) or a successor
  // renderer.
  assert.equal(ghostPlayer.group.parent, null);
  assert.equal(ghostPlayer.group.children.length, meshes);
  assert.equal(disposed.materials, 0);
  assert.equal(disposed.geometries, 0);
  assert.equal(ghostPlayer.hasGhost, true);
  assert.equal(ghostPlayer.update(2)?.x, 2);
  assert.equal(ghostPlayer.frameIndex, 2);
  // A successor scene can adopt the same group without any resource loss.
  const successor = new Scene();
  successor.add(ghostPlayer.group);
  assert.equal(ghostPlayer.group.parent, successor);
  assert.equal(ghostPlayer.group.children.length, meshes);
  assert.equal(disposed.materials, 0);
  assert.equal(disposed.geometries, 0);
  // And a second renderer dispose (now owning nothing) stays a no-op for it.
  renderer.dispose();
  assert.equal(disposed.materials, 0);
  assert.equal(disposed.geometries, 0);
  assert.equal(ghostPlayer.group.children.length, meshes);
});
