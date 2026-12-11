import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Mesh, PlaneGeometry, type MeshBasicMaterial } from 'three';
import {
  DAY,
  DAY_PALETTE,
  NIGHT,
  NIGHT_PALETTE,
  PALETTES,
  TRAIL_COLORS,
  TRAIL_FRESH_COLOR,
  TRAIL_HOT_SECONDS,
  TRAIL_MAX_AGE_SECONDS,
  TRAIL_MID_COLOR,
  TRAIL_OLD_COLOR,
  getPalette,
  hexToRgb,
  nightTrailStamp,
  trailColor,
  trailColorBanded,
  trailColorForAgeTicks,
  trailColorRgb,
  trailSampleBucket,
} from '../src/render/Palette.ts';
import {
  computeCameraBounds,
  isInsideView,
  worldToNdc,
} from '../src/render/framing.ts';
import {
  DEATH_BURST_SECONDS,
  wispScaleFor,
  wispStretchFor,
  Wisp,
} from '../src/render/Wisp.ts';
import { createOutlinedRect, trailSegmentQuad } from '../src/render/Shapes.ts';
import {
  isEntityVisibleInMode,
  normalizeSimState,
} from '../src/render/normalize.ts';
import { createInitialSimState } from '../src/sim/types.ts';

test('the shipped shell boots on the canonical Day background', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('--bg: #faf3e3'));
  assert.ok(html.includes('<meta name="theme-color" content="#FAF3E3" />'));
  assert.ok(html.includes('background: var(--bg)'));
});

test('Day and Night backgrounds are the canonical sampled hexes', () => {
  assert.equal(DAY_PALETTE.background, '#FAF3E3');
  assert.equal(NIGHT_PALETTE.background, '#0B1026');
  assert.equal(DAY_PALETTE.bg, DAY_PALETTE.background);
  assert.equal(NIGHT_PALETTE.bg, NIGHT_PALETTE.background);
  // Day is cream/coral, Night is navy/mint; solid is the primary shape colour.
  assert.equal(DAY_PALETTE.solid, '#EF7D65');
  assert.equal(NIGHT_PALETTE.solid, '#7DF9D4');
  assert.equal(DAY, DAY_PALETTE);
  assert.equal(NIGHT, NIGHT_PALETTE);
  assert.equal(PALETTES.day, DAY_PALETTE);
  assert.equal(PALETTES.night, NIGHT_PALETTE);
  assert.equal(getPalette('day').background, '#FAF3E3');
  assert.equal(getPalette('night').background, '#0B1026');
  assert.equal(hexToRgb('#FAF3E3').r, 250 / 255);
});

test('trail colours hit mint when fresh and red at five seconds', () => {
  assert.equal(trailColor(0), TRAIL_FRESH_COLOR);
  assert.equal(trailColor(-1), TRAIL_FRESH_COLOR);
  assert.equal(trailColor(Number.NaN), TRAIL_FRESH_COLOR);
  assert.equal(trailColor(TRAIL_HOT_SECONDS), TRAIL_OLD_COLOR);
  assert.equal(trailColor(5), '#FF3B3B');
  assert.equal(trailColor(60), TRAIL_OLD_COLOR);
  assert.equal(trailColorForAgeTicks(0), '#7DF9D4');
  assert.equal(trailColorForAgeTicks(5 * 60), '#FF3B3B');
  assert.equal(trailColor(2.5), TRAIL_MID_COLOR);
  assert.deepEqual(TRAIL_COLORS, ['#7DF9D4', '#9B6BFF', '#FF3B3B']);
  const red = trailColorRgb(5);
  assert.equal(red.r, 1);
  assert.equal(red.g, 59 / 255);
  assert.equal(red.b, 59 / 255);
});

test('rendered trail colours land on exact mint, violet and red bands', () => {
  // Bands are centred on the canonical ages: fresh history renders exact
  // mint around age zero, not a near-mint blend a pixel sampler cannot
  // identify, and a five-second-old snapshot renders exact red.
  assert.equal(trailColorBanded(0), TRAIL_FRESH_COLOR);
  assert.equal(trailColorBanded(0.24), TRAIL_FRESH_COLOR);
  assert.equal(trailColorBanded(2.5), TRAIL_MID_COLOR);
  assert.equal(trailColorBanded(2.74), TRAIL_MID_COLOR);
  assert.equal(trailColorBanded(5), TRAIL_OLD_COLOR);
  assert.equal(trailColorBanded(6), TRAIL_OLD_COLOR);
  assert.equal(trailColorBanded(-1), TRAIL_FRESH_COLOR);
  assert.equal(trailColorBanded(Number.NaN), TRAIL_FRESH_COLOR);
  // The red band is centred on five seconds, so just shy of it the whole
  // segment already reads as the red warning instead of a boundary vertex.
  assert.equal(trailColorBanded(4.9), TRAIL_OLD_COLOR);
  assert.equal(trailColorBanded(4.74), trailColor(4.5));
  // Between band centres the rendered colour still follows the ramp.
  assert.equal(trailColorBanded(1), trailColor(1));
  assert.equal(trailColorBanded(4.24), trailColor(4));
  assert.equal(trailColorBanded(0.26), trailColor(0.5));
});

test('night trail stamps stay above the buffer floor', () => {
  const anchor = 1000;
  const maxAgeTicks = TRAIL_MAX_AGE_SECONDS * 60;
  // Fresh night history starts at the write head.
  assert.equal(nightTrailStamp(anchor, 0, maxAgeTicks), anchor);
  // Five-second-old history is still exact red.
  assert.equal(trailColorForAgeTicks(maxAgeTicks - 60), '#FF3B3B');
  assert.equal(
    nightTrailStamp(anchor, maxAgeTicks - 60, maxAgeTicks),
    anchor + 60 - maxAgeTicks,
  );
  // Past the floor the cursor holds on the oldest retained tick instead of
  // stamping below it, which would prune every trail instantly.
  assert.equal(
    nightTrailStamp(anchor, maxAgeTicks, maxAgeTicks),
    anchor - maxAgeTicks + 1,
  );
  assert.equal(
    nightTrailStamp(anchor, maxAgeTicks * 10, maxAgeTicks),
    anchor - maxAgeTicks + 1,
  );
  assert.ok(
    nightTrailStamp(anchor, Number.MAX_SAFE_INTEGER, maxAgeTicks) >=
      anchor - maxAgeTicks,
  );
});

test('trail sampling advances one bucket per period however frames fall', () => {
  // The render loop runs at the display rate, so frames routinely straddle a
  // sample period. Bucket sampling still records exactly one node per period
  // instead of skipping periods and stretching the trail into dotted gaps.
  const frames = [0, 2, 5, 7, 11, 13, 17, 23];
  const buckets = frames.map(trailSampleBucket);
  const recorded = buckets.filter((bucket, i) => i === 0 || bucket !== buckets[i - 1]);
  assert.deepEqual(recorded, [0, 1, 2, 3]);
  // A Night cursor retreats, so buckets step backwards and keep sampling.
  assert.deepEqual([24, 23, 18, 17, 12, 11].map(trailSampleBucket), [4, 3, 3, 2, 2, 1]);
  assert.equal(trailSampleBucket(Number.NaN), 0);
});

test('trail colours interpolate between mint, violet and red', () => {
  const early = trailColor(1);
  const late = trailColor(4);
  assert.notEqual(early, TRAIL_FRESH_COLOR);
  assert.notEqual(early, TRAIL_MID_COLOR);
  assert.notEqual(late, TRAIL_MID_COLOR);
  assert.notEqual(late, TRAIL_OLD_COLOR);
  assert.equal(trailColor(0.0001).startsWith('#'), true);
});

test('1280x720 keeps the camera in tile units and frames the player', () => {
  const framing = computeCameraBounds(10, 1280, 720);
  assert.equal(framing.width, 1280);
  assert.equal(framing.height, 720);
  assert.equal(framing.halfHeight, 5);
  assert.equal(framing.halfWidth, 5 * (1280 / 720));
  assert.equal(framing.aspect, 1280 / 720);

  const player = { x: 12.5, y: -3.25 };
  const ndc = worldToNdc(player.x, player.y, framing, player.x, player.y);
  assert.equal(ndc.x, 0);
  assert.equal(ndc.y, 0);
  assert.equal(isInsideView(ndc), true);

  const edge = worldToNdc(player.x + framing.halfWidth, player.y, framing, player.x, player.y);
  assert.equal(edge.x, 1);
});

test('camera bounds clamp zero-sized boot measurements', () => {
  const framing = computeCameraBounds(10, 0, 0);
  assert.equal(framing.width, 1);
  assert.equal(framing.height, 1);
  assert.equal(framing.aspect, 1);
  assert.equal(framing.halfWidth, 5);
  assert.equal(framing.halfHeight, 5);
});

test('trail ribbon quad widens a segment to both sides in tile units', () => {
  const quad = trailSegmentQuad(0, 0, 2, 0, 0.05);
  assert.ok(quad);
  assert.equal(quad.length, 12);
  const xs = quad.filter((_, i) => i % 2 === 0);
  const ys = quad.filter((_, i) => i % 2 === 1);
  assert.ok(Math.min(...xs) >= 0 && Math.max(...xs) <= 2);
  assert.ok(Math.abs(Math.max(...ys) - 0.05) < 1e-9);
  assert.ok(Math.abs(Math.min(...ys) + 0.05) < 1e-9);

  const vertical = trailSegmentQuad(1, 1, 1, 3, 0.05);
  assert.ok(vertical);
  assert.ok(Math.abs(Math.max(...vertical.filter((_, i) => i % 2 === 0)) - 1.05) < 1e-9);

  assert.equal(trailSegmentQuad(1, 1, 1, 1, 0.05), null);
});

test('partial SimStates are normalized instead of throwing on render', () => {
  // A hand-built minimal state (player only, no world arrays) must fill
  // safe defaults in place and keep the supplied values.
  const minimal = {
    tick: 61,
    mode: 'night',
    persistent: { player: { x: 3, y: 2, vx: 1, vy: Number.NaN, grounded: true } },
  } as unknown as ReturnType<typeof createInitialSimState>;
  const normalized = normalizeSimState(minimal, 'day');
  assert.equal(normalized.mode, 'night');
  assert.equal(normalized.tick, 61);
  assert.equal(normalized.persistent.player.x, 3);
  assert.equal(normalized.persistent.player.y, 2);
  assert.equal(normalized.persistent.player.vy, 0);
  assert.equal(normalized.persistent.player.facing, 1);
  assert.deepEqual(normalized.world.movers, []);
  assert.deepEqual(normalized.world.enemies, []);
  assert.deepEqual(normalized.persistent.collectedSparks, []);

  // Null state and an invalid mode fall back instead of propagating NaNs.
  const blank = normalizeSimState(null, 'night');
  assert.equal(blank.mode, 'night');
  assert.equal(blank.tick, 0);
  assert.equal(blank.persistent.player.x, 0);
  const nanPlayer = normalizeSimState(
    {
      tick: Number.NaN,
      mode: 'bogus',
      persistent: { player: { x: Number.NaN, y: undefined } },
      world: { movers: [null], crumbles: [], enemies: [], projectiles: [] },
    } as unknown as ReturnType<typeof createInitialSimState>,
  );
  assert.equal(nanPlayer.mode, 'day');
  assert.equal(nanPlayer.tick, 0);
  assert.equal(nanPlayer.persistent.player.x, 0);
  assert.deepEqual(nanPlayer.world.movers, []);

  // A full valid state passes through with its values intact.
  const full = createInitialSimState();
  full.tick = 300;
  full.world.enemies = [{ id: 'e1', x: 1.5, y: -2, direction: -1 }];
  const kept = normalizeSimState(full);
  assert.equal(kept.tick, 300);
  assert.equal(kept.world.enemies[0].x, 1.5);
  assert.equal(kept.world.enemies[0].direction, -1);
});

test('entity layer modes decide Day/Night visibility', () => {
  assert.equal(isEntityVisibleInMode(undefined, 'day'), true);
  assert.equal(isEntityVisibleInMode(undefined, 'night'), true);
  assert.equal(isEntityVisibleInMode('both', 'night'), true);
  assert.equal(isEntityVisibleInMode('day', 'day'), true);
  assert.equal(isEntityVisibleInMode('day', 'night'), false);
  assert.equal(isEntityVisibleInMode('night', 'day'), false);
  assert.equal(isEntityVisibleInMode('night', 'night'), true);
});

test('wisp stays finite on non-finite velocity and partial states', () => {
  assert.equal(wispStretchFor(Number.NaN, false), 0);
  assert.deepEqual(wispScaleFor(Number.NaN), { x: 1, y: 1 });
  const wisp = new Wisp(DAY_PALETTE);
  const partial = {
    tick: 3,
    persistent: { player: { x: Number.NaN, y: 1, vx: Number.NaN, vy: Number.NaN } },
  } as unknown as ReturnType<typeof createInitialSimState>;
  wisp.update(partial, Number.NaN);
  assert.ok(Number.isFinite(wisp.group.position.x));
  assert.ok(Number.isFinite(wisp.group.scale.x));
  assert.ok(Number.isFinite(wisp.group.scale.y));
  wisp.dispose();
});

test('wisp pose stretches upward and squashes on landing', () => {
  assert.equal(wispStretchFor(0, true), 0);
  assert.ok(wispStretchFor(12, false) > 0);
  assert.ok(wispStretchFor(-12, false) < 0);

  const rising = wispScaleFor(1);
  assert.ok(rising.y > 1);
  assert.ok(rising.x < 1);

  const falling = wispScaleFor(-1);
  assert.ok(falling.y < 1);
  assert.ok(falling.x > 1);
});

test('outlined shapes layer a thicker outline behind the flat fill', () => {
  const shape = createOutlinedRect(2, 1, {
    fill: DAY_PALETTE.solid,
    outline: DAY_PALETTE.outline,
    outlineWidth: 0.1,
  });
  const [outline, fill] = shape.object.children.filter(
    (child): child is Mesh => child instanceof Mesh,
  );
  assert.ok(outline.geometry instanceof PlaneGeometry);
  assert.ok(fill.geometry instanceof PlaneGeometry);
  assert.equal(outline.geometry.parameters.width, 2.2);
  assert.equal(outline.geometry.parameters.height, 1.2);
  assert.equal(fill.geometry.parameters.width, 2);
  assert.equal(fill.geometry.parameters.height, 1);
  assert.equal(
    `#${(outline.material as MeshBasicMaterial).color.getHexString().toUpperCase()}`,
    DAY_PALETTE.outline,
  );
  assert.equal(
    `#${(fill.material as MeshBasicMaterial).color.getHexString().toUpperCase()}`,
    DAY_PALETTE.solid,
  );
  assert.ok(fill.position.z > outline.position.z);
  shape.dispose();
});

test('wisp inverts its accent on swap and stretches while airborne', () => {
  const wisp = new Wisp(DAY_PALETTE);
  const ring = wisp.group.children[1] as Mesh;
  const ringColor = (): string =>
    `#${(ring.material as MeshBasicMaterial).color.getHexString().toUpperCase()}`;
  assert.equal(ringColor(), DAY_PALETTE.accent);
  // The accent must land on a sampled pixel unblended: full-opacity ring
  // and core drawn after the additive glow.
  const ringMaterial = ring.material as MeshBasicMaterial;
  assert.equal(ringMaterial.opacity, 1);
  assert.ok(ring.renderOrder > wisp.group.children[0].renderOrder);
  const core = wisp.group.children[3] as Mesh;
  assert.equal((core.material as MeshBasicMaterial).opacity, 1);
  assert.ok(core.renderOrder > ring.renderOrder);

  wisp.setMode('night', NIGHT_PALETTE, true);
  assert.equal(wisp.currentMode, 'night');
  assert.equal(wisp.accentProgress, 1);
  assert.equal(ringColor(), NIGHT_PALETTE.accent);

  const state = createInitialSimState();
  state.tick = 1;
  state.persistent.player.vy = 14;
  state.persistent.player.grounded = false;
  for (let frame = 0; frame < 12; frame += 1) wisp.update(state, 1 / 60);
  assert.ok(wisp.squashStretch > 0.5);
  assert.ok(wisp.group.scale.y > 1);
  assert.ok(wisp.group.scale.x < 1);
  wisp.dispose();
});

test('death hides the wisp and pops a world-anchored burst, then it fades', () => {
  const wisp = new Wisp(DAY_PALETTE);
  assert.equal(wisp.isBursting, false);
  assert.equal(wisp.burstGroup.visible, false);

  const dead = createInitialSimState();
  dead.tick = 500;
  dead.status = 'dead';
  dead.persistent.player.x = 3;
  dead.persistent.player.y = -4;
  wisp.update(dead, 1 / 60);
  assert.equal(wisp.group.visible, false, 'freeze-frame hides the wisp');
  assert.equal(wisp.isBursting, true);
  assert.equal(wisp.burstGroup.visible, true);
  assert.deepEqual(
    { x: wisp.burstGroup.position.x, y: wisp.burstGroup.position.y },
    { x: 3, y: -4 },
  );
  const ring = wisp.burstGroup.children[0] as Mesh;
  const ringScaleAtDeath = ring.scale.x;
  assert.ok(ringScaleAtDeath >= 1);

  // The burst outlives the freeze at the death spot, then fades away.
  const playing = createInitialSimState();
  playing.tick = 501;
  playing.persistent.player.x = -4.5;
  playing.persistent.player.y = 0.5;
  wisp.update(playing, 1 / 60);
  assert.equal(wisp.group.visible, true, 'respawned wisp is drawn again');
  assert.equal(wisp.burstGroup.position.x, 3, 'burst stays at the death spot');
  assert.ok((wisp.burstGroup.children[0] as Mesh).scale.x > ringScaleAtDeath);
  for (let frame = 0; frame < 60; frame += 1) wisp.update(playing, 1 / 60);
  assert.equal(wisp.isBursting, false);
  assert.equal(wisp.burstGroup.visible, false);
  assert.ok(wisp.burstAgeSeconds >= DEATH_BURST_SECONDS);
  wisp.dispose();
});
