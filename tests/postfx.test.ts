import test from 'node:test';
import assert from 'node:assert/strict';
import { Camera, Scene, Vector2, type WebGLRenderer } from 'three';
import {
  FpsMonitor,
  POSTFX_AFTERIMAGE_SECONDS,
  POSTFX_FPS_THRESHOLD,
  POSTFX_LOW_FPS_SECONDS,
  PostFx,
  afterimageDampFor,
  decayAfterimage,
  postFxModeEffects,
} from '../src/render/PostFx.ts';

test('Post FX thresholds match the acceptance contract', () => {
  assert.equal(POSTFX_FPS_THRESHOLD, 45);
  assert.equal(POSTFX_LOW_FPS_SECONDS, 3);
});

test('30 fps must persist for three seconds before auto-degrade', () => {
  const monitor = new FpsMonitor();
  const short = new FpsMonitor();
  for (let frame = 0; frame < 89; frame += 1) short.sample(1 / 30);
  assert.equal(short.isDegraded, false, '2.97 s of low FPS is not sustained');

  let crossed = false;
  for (let frame = 0; frame < 90; frame += 1) {
    crossed = monitor.sample(1 / 30) || crossed;
  }
  assert.equal(crossed, true);
  assert.equal(monitor.isDegraded, true);
  assert.ok(monitor.lowFpsDuration >= POSTFX_LOW_FPS_SECONDS - 1e-9);
  assert.equal(monitor.fps, 30);
  assert.equal(monitor.frameTimeMs, 1000 / 30);
});

test('a good frame resets the low-FPS streak', () => {
  const monitor = new FpsMonitor();
  monitor.simulate(30, 2);
  assert.ok(monitor.lowFpsDuration > 0);
  monitor.sample(1 / 60);
  assert.equal(monitor.lowFpsDuration, 0);
  monitor.simulate(30, 2);
  assert.equal(monitor.isDegraded, false);
  assert.equal(monitor.simulate(60, 5), false);
});

test('hidden-tab stalls are ignored instead of blamed on the GPU', () => {
  const monitor = new FpsMonitor();
  monitor.simulate(30, 2.5);
  monitor.sample(1);
  assert.equal(monitor.isDegraded, false);
  assert.equal(monitor.simulate(30, 0.6), true);
});

test('afterimage feedback stays positive for five frames then reaches zero', () => {
  let strength = 1;
  const damped: number[] = [];
  for (let frame = 0; frame < 5; frame += 1) {
    strength = decayAfterimage(strength, 1 / 60);
    damped.push(afterimageDampFor(strength));
  }
  assert.ok(strength > 0, 'the uniform is still positive five frames after a swap');
  assert.ok(damped.every((value) => value > 0));
  assert.ok(damped[4] < damped[0], 'the afterimage decays every frame');

  let faded = strength;
  for (let frame = 0; frame < 120; frame += 1) {
    faded = decayAfterimage(faded, 1 / 60);
  }
  assert.equal(faded, 0);
  assert.equal(afterimageDampFor(faded), 0);
  assert.ok(POSTFX_AFTERIMAGE_SECONDS < 1);
  assert.equal(decayAfterimage(Number.NaN, 1 / 60), 0);
  assert.equal(decayAfterimage(0.5, Number.NaN), 0.5);

  // A 4 fps display may present only five frames in over a second; the
  // acceptance window still sees a positive uniform, then the fade ends.
  let slow = 1;
  for (let frame = 0; frame < 5; frame += 1) {
    slow = decayAfterimage(slow, 0.25);
  }
  assert.ok(slow > 0);
  assert.equal(decayAfterimage(slow, 0.25), 0);
});

test('chromatic aberration and vignette are Night-only and toggle with Post FX', () => {
  assert.deepEqual(postFxModeEffects(true, 'day'), {
    chromaticAberration: 0,
    vignette: 0,
  });
  const night = postFxModeEffects(true, 'night');
  assert.ok(night.chromaticAberration > 0);
  assert.ok(night.vignette > 0);
  assert.deepEqual(postFxModeEffects(false, 'night'), {
    chromaticAberration: 0,
    vignette: 0,
  });
});

test('Post FX falls back to the flat renderer when the composer cannot start', () => {
  const renderer = {
    getSize(target: Vector2): Vector2 {
      return target.set(320, 180);
    },
    getPixelRatio(): number {
      return 1;
    },
  } as unknown as WebGLRenderer;
  const scene = new Scene();
  const camera = new Camera();
  const fx = new PostFx(renderer, scene, camera, { initialEnabled: true });
  // Node has no window, so the afterimage render targets cannot be created;
  // the availability contract is that the game keeps painting without them.
  assert.equal(fx.isAvailable(), false);
  assert.equal(fx.isEnabled(), false);
  assert.equal(fx.isFallback(), true);
  assert.doesNotThrow(() => fx.update(1 / 60, 'night'));
  assert.equal(fx.render(scene, camera, 1 / 60), false);
  assert.equal(fx.getState().fallback, true);
  assert.equal(fx.setEnabled(true), false);
  fx.dispose();
});
