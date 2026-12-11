import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY,
  DAY_PALETTE,
  NIGHT,
  NIGHT_PALETTE,
  PALETTES,
  TRAIL_COLORS,
  TRAIL_FRESH_COLOR,
  TRAIL_HOT_SECONDS,
  TRAIL_MID_COLOR,
  TRAIL_OLD_COLOR,
  getPalette,
  hexToRgb,
  trailColor,
  trailColorForAgeTicks,
  trailColorRgb,
} from '../src/render/Palette.ts';
import {
  computeCameraBounds,
  isInsideView,
  worldToNdc,
} from '../src/render/framing.ts';
import { wispScaleFor, wispStretchFor } from '../src/render/Wisp.ts';
import { inputActionsForKey } from '../src/game/Input.ts';
import { trailSegmentQuad } from '../src/render/Shapes.ts';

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

test('input actions resolve from code-only and key-only events', () => {
  // Physical keyboards set both fields; synthetic/CDP events may set one.
  assert.deepEqual(inputActionsForKey('ShiftLeft', 'Shift'), ['swap']);
  assert.deepEqual(inputActionsForKey('', 'Shift'), ['swap']);
  assert.deepEqual(inputActionsForKey('KeyX', ''), ['swap']);
  assert.deepEqual(inputActionsForKey('', 'x'), ['swap']);
  assert.deepEqual(inputActionsForKey('ArrowRight', ''), ['right']);
  assert.deepEqual(inputActionsForKey('', 'ArrowRight'), ['right']);
  assert.deepEqual(inputActionsForKey('', 'd'), ['right']);
  assert.deepEqual(inputActionsForKey('KeyA', 'a'), ['left']);
  assert.deepEqual(inputActionsForKey('', ' '), ['jump']);
  assert.deepEqual(inputActionsForKey('Space', ' '), ['jump']);
  assert.deepEqual(inputActionsForKey('Enter', 'Enter'), []);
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
