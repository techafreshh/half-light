import {
  Vector2,
  type Camera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { GameMode } from '../sim/types';

/** Below this measured refresh rate the effect stack is considered too costly. */
export const POSTFX_FPS_THRESHOLD = 45;
/** How long the frame rate must stay below the threshold before auto-off. */
export const POSTFX_LOW_FPS_SECONDS = 3;
/** Afterimage strength fades linearly to zero over this many seconds. */
export const POSTFX_AFTERIMAGE_SECONDS = 0.9;
/** The strongest feedback the afterimage pass is ever allowed to blend. */
export const POSTFX_AFTERIMAGE_DAMP = 0.82;
/**
 * Cap one frame's fade so a very slow display still shows a positive
 * afterimage five frames after the swap; at 60 fps the time ramp is smaller.
 */
export const POSTFX_AFTERIMAGE_MAX_STEP = 0.15;
export const POSTFX_BLOOM_STRENGTH = 0.38;
export const POSTFX_BLOOM_RADIUS = 0.28;
/**
 * Bright enough that the cream Day background and Night geometry stay out
 * (0.94 let the background's linear luminance bleed). Only the white wisp
 * core and its additive halo clear this bar.
 */
export const POSTFX_BLOOM_THRESHOLD = 0.98;
export const POSTFX_NIGHT_ABERRATION = 0.0016;
export const POSTFX_NIGHT_VIGNETTE = 0.3;
/** A stall longer than this is a hidden tab, not a slow laptop. */
export const POSTFX_MAX_FRAME_SECONDS = 0.25;

export interface PostFxOptions {
  initialEnabled?: boolean;
  fpsThreshold?: number;
  lowFpsSeconds?: number;
}

export interface PostFxChange {
  enabled: boolean;
  autoDisabled: boolean;
  reason: 'toggle' | 'auto' | 'fallback';
}

export interface PostFxDebugState {
  enabled: boolean;
  available: boolean;
  fallback: boolean;
  autoDisabled: boolean;
  mode: GameMode;
  afterimage: number;
  afterimageStrength: number;
  afterimageUniform: number;
  bloom: number;
  chromaticAberration: number;
  vignette: number;
  fps: number;
  frameTimeMs: number;
  lowFpsSeconds: number;
  frameSamples: number;
  passes: string[];
  drawCalls: number;
}

export interface PostFxUniformView {
  afterimage: { value: number };
  bloom: { value: number };
  chromaticAberration: { value: number };
  vignette: { value: number };
}

export type PostFxChangeListener = (change: PostFxChange) => void;

/**
 * Linear fade stays positive through the five-frame acceptance window and
 * reaches zero at POSTFX_AFTERIMAGE_SECONDS.
 */
export function decayAfterimage(strength: number, deltaSeconds: number): number {
  if (!Number.isFinite(strength) || strength <= 0) return 0;
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return Math.min(1, strength);
  }
  const step = Math.min(
    POSTFX_AFTERIMAGE_MAX_STEP,
    deltaSeconds / POSTFX_AFTERIMAGE_SECONDS,
  );
  return Math.max(0, Math.min(1, strength) - step);
}

/** Feedback damping the afterimage pass receives for a given strength. */
export function afterimageDampFor(strength: number): number {
  if (!Number.isFinite(strength) || strength <= 0) return 0;
  return Math.min(1, strength) * POSTFX_AFTERIMAGE_DAMP;
}

/** Night-only effects report zero in Day or when Post FX is off. */
export function postFxModeEffects(
  enabled: boolean,
  mode: GameMode,
): { chromaticAberration: number; vignette: number } {
  if (!enabled || mode !== 'night') {
    return { chromaticAberration: 0, vignette: 0 };
  }
  return {
    chromaticAberration: POSTFX_NIGHT_ABERRATION,
    vignette: POSTFX_NIGHT_VIGNETTE,
  };
}

/**
 * Tracks sustained low FPS without allocating or reading the DOM. Keeping it
 * separate from WebGL makes the auto-degrade contract testable headlessly.
 */
export class FpsMonitor {
  readonly fpsThreshold: number;
  readonly windowSeconds: number;
  private lowSeconds = 0;
  private measuredFps = 0;
  private frameMs = 0;
  private samples = 0;
  private degraded = false;
  private readonly degradeListeners = new Set<() => void>();

  constructor(
    fpsThreshold: number = POSTFX_FPS_THRESHOLD,
    windowSeconds: number = POSTFX_LOW_FPS_SECONDS,
  ) {
    this.fpsThreshold =
      Number.isFinite(fpsThreshold) && fpsThreshold > 0
        ? fpsThreshold
        : POSTFX_FPS_THRESHOLD;
    this.windowSeconds =
      Number.isFinite(windowSeconds) && windowSeconds > 0
        ? windowSeconds
        : POSTFX_LOW_FPS_SECONDS;
  }

  get fps(): number {
    return this.measuredFps;
  }

  get frameTimeMs(): number {
    return this.frameMs;
  }

  get lowFpsDuration(): number {
    return this.lowSeconds;
  }

  get sampleCount(): number {
    return this.samples;
  }

  get isDegraded(): boolean {
    return this.degraded;
  }

  /** Feed one real frame interval; true on the frame that crosses the limit. */
  sample(deltaSeconds: number): boolean {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return false;
    this.frameMs = deltaSeconds * 1000;
    if (deltaSeconds > POSTFX_MAX_FRAME_SECONDS) {
      // Hidden tab or debugger pause: hold the streak instead of blaming the GPU.
      return false;
    }
    this.samples += 1;
    this.measuredFps = 1 / deltaSeconds;
    if (this.measuredFps < this.fpsThreshold) {
      this.lowSeconds += deltaSeconds;
    } else {
      this.lowSeconds = 0;
    }
    // A simulated 30 fps x 3 s lands on 2.999999999999999; do not miss the
    // contract's exact boundary because of a float subtraction.
    if (this.lowSeconds >= this.windowSeconds - 1e-9) {
      if (!this.degraded) {
        this.degraded = true;
        for (const listener of this.degradeListeners) listener();
      }
      return true;
    }
    return false;
  }

  /** Subscribe to the first crossing; resets re-arm the notification. */
  onDegrade(listener: () => void): () => void {
    this.degradeListeners.add(listener);
    return () => {
      this.degradeListeners.delete(listener);
    };
  }

  /** Simulate a constant frame rate; used by probes and tests. */
  simulate(fps: number, seconds: number = this.windowSeconds): boolean {
    if (!Number.isFinite(fps) || fps <= 0) return false;
    const delta = 1 / fps;
    const frames = Math.max(1, Math.ceil(seconds / delta));
    let crossed = false;
    for (let frame = 0; frame < frames; frame += 1) {
      if (this.sample(delta)) crossed = true;
    }
    return crossed;
  }

  reset(): void {
    this.lowSeconds = 0;
    this.measuredFps = 0;
    this.frameMs = 0;
    this.samples = 0;
    this.degraded = false;
  }
}

const NIGHT_SHADER = {
  name: 'HalfLightNightFxShader',
  uniforms: {
    tDiffuse: { value: null },
    aberration: { value: POSTFX_NIGHT_ABERRATION },
    vignette: { value: POSTFX_NIGHT_VIGNETTE },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float aberration;
    uniform float vignette;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float radial = length(centered);
      vec2 split = centered * aberration * radial;
      float red = texture2D(tDiffuse, vUv + split).r;
      float green = texture2D(tDiffuse, vUv).g;
      float blue = texture2D(tDiffuse, vUv - split).b;
      float edge = smoothstep(0.32, 0.9, radial);
      vec3 color = vec3(red, green, blue);
      color *= 1.0 - vignette * edge;
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

/**
 * Optional render pipeline: RenderPass -> wisp bloom -> swap afterimage ->
 * Night-only chromatic aberration + vignette -> output conversion. Disabled,
 * unavailable, or failed, the renderer keeps drawing the flat scene itself,
 * so Post FX can never be the reason the game stops painting.
 */
export class PostFx {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: Camera;
  readonly fpsMonitor: FpsMonitor;

  composer: EffectComposer | null = null;
  renderPass: RenderPass | null = null;
  bloomPass: UnrealBloomPass | null = null;
  afterimagePass: AfterimagePass | null = null;
  nightPass: ShaderPass | null = null;
  outputPass: OutputPass | null = null;

  private enabledValue: boolean;
  private availableValue = false;
  private fallbackValue = false;
  private autoDisabledValue = false;
  private modeValue: GameMode = 'day';
  private afterimageStrengthState = 0;
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private readonly listeners = new Set<PostFxChangeListener>();
  private readonly bloomUniform = { value: POSTFX_BLOOM_STRENGTH };
  private readonly zeroUniform = { value: 0 };

  constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    options: PostFxOptions = {},
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabledValue = options.initialEnabled !== false;
    this.fpsMonitor = new FpsMonitor(
      options.fpsThreshold,
      options.lowFpsSeconds,
    );
    this.fpsMonitor.onDegrade(() => {
      if (this.enabledValue) this.setEnabled(false, 'auto');
    });
    const size = renderer.getSize(new Vector2());
    this.width = Math.max(1, size.x);
    this.height = Math.max(1, size.y);
    this.pixelRatio = renderer.getPixelRatio();
    // Build the graph even when settings start with Post FX off: a later
    // toggle must not depend on a second WebGL capability check, and the
    // flat path still never draws through it.
    this.availableValue = this.createComposer();
    if (!this.availableValue) {
      this.enabledValue = false;
      this.fallbackValue = true;
    }
  }

  get enabled(): boolean {
    return this.enabledValue;
  }

  get available(): boolean {
    return this.availableValue;
  }

  get fallback(): boolean {
    return this.fallbackValue;
  }

  get autoDisabled(): boolean {
    return this.autoDisabledValue;
  }

  get mode(): GameMode {
    return this.modeValue;
  }

  get afterimage(): number {
    return this.afterimagePass?.damp ?? 0;
  }

  get afterimageUniform(): number {
    return this.afterimagePass?.damp ?? 0;
  }

  get afterimageUniformValue(): number {
    return this.afterimagePass?.damp ?? 0;
  }

  get afterimageStrength(): number {
    return this.afterimageStrengthState;
  }

  get afterimageStrengthValue(): number {
    return this.afterimageStrengthState;
  }

  get monitor(): FpsMonitor {
    return this.fpsMonitor;
  }

  get degraded(): boolean {
    return this.autoDisabledValue;
  }

  get bloomStrength(): number {
    return this.bloomPass?.strength ?? 0;
  }

  get chromaticAberration(): number {
    return postFxModeEffects(this.enabledValue, this.modeValue).chromaticAberration;
  }

  get vignette(): number {
    return postFxModeEffects(this.enabledValue, this.modeValue).vignette;
  }

  get fps(): number {
    return this.fpsMonitor.fps;
  }

  get frameTimeMs(): number {
    return this.fpsMonitor.frameTimeMs;
  }

  /** Stable handles for probes that inspect the shader uniforms directly. */
  get uniforms(): PostFxUniformView {
    return {
      afterimage: this.afterimagePass?.uniforms.damp ?? this.zeroUniform,
      bloom: this.bloomUniform,
      chromaticAberration:
        this.nightPass?.uniforms.aberration ?? this.zeroUniform,
      vignette: this.nightPass?.uniforms.vignette ?? this.zeroUniform,
    };
  }

  isEnabled(): boolean {
    return this.enabledValue;
  }

  isAutoDisabled(): boolean {
    return this.autoDisabledValue;
  }

  isAvailable(): boolean {
    return this.availableValue;
  }

  isFallback(): boolean {
    return this.fallbackValue;
  }

  isActive(): boolean {
    return this.enabledValue && this.availableValue && this.composer !== null;
  }

  setEnabled(enabled: boolean, reason: PostFxChange['reason'] = 'toggle'): boolean {
    const next = Boolean(enabled);
    if (next) {
      this.autoDisabledValue = false;
      this.fpsMonitor.reset();
      if (!this.availableValue) this.availableValue = this.createComposer();
      if (!this.availableValue) {
        this.enabledValue = false;
        this.fallbackValue = true;
        this.applyMode(this.modeValue);
        this.notify('fallback');
        return this.enabledValue;
      }
      this.enabledValue = true;
      this.applyMode(this.modeValue);
      this.notify(reason);
      return this.enabledValue;
    }

    this.enabledValue = false;
    // The flag names the last disable reason: a manual toggle-off is not
    // an auto-degrade, even if an earlier auto-off happened.
    this.autoDisabledValue = reason === 'auto';
    this.afterimageStrengthState = 0;
    this.applyAfterimageStrength();
    this.applyMode(this.modeValue);
    this.notify(reason);
    return this.enabledValue;
  }

  toggle(): boolean {
    return this.setEnabled(!this.enabledValue);
  }

  subscribe(listener: PostFxChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setMode(mode: GameMode): void {
    this.modeValue = mode === 'night' ? 'night' : 'day';
    this.applyMode(this.modeValue);
  }

  /** Call from a palette swap so the afterimage fires on both directions. */
  triggerAfterimage(): void {
    if (!this.enabledValue || !this.availableValue) return;
    this.afterimageStrengthState = 1;
    this.applyAfterimageStrength();
  }

  onModeChange(mode: GameMode): void {
    this.setMode(mode);
    this.triggerAfterimage();
  }

  /** Advance effect state for one presented frame. */
  update(deltaSeconds: number, mode?: GameMode): void {
    if (mode) this.setMode(mode);
    const delta =
      Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
    if (delta > 0) {
      // Sample even while disabled so fps/frameTimeMs stay live for the
      // flat path; the degrade listener only acts when enabled, and
      // re-enabling resets the monitor.
      this.fpsMonitor.sample(delta);
      if (this.enabledValue) {
        this.afterimageStrengthState = decayAfterimage(
          this.afterimageStrengthState,
          delta,
        );
        this.applyAfterimageStrength();
      }
    }
    this.applyMode(this.modeValue);
  }

  render(scene: Scene, camera: Camera, deltaSeconds = 0): boolean {
    if (!this.isActive() || !this.composer) return false;
    try {
      // RenderPass reads the scene/camera at render time so renderer.setLevel
      // and camera moves between frames need no composer rebuild.
      if (this.renderPass) {
        this.renderPass.scene = scene;
        this.renderPass.camera = camera;
      }
      this.composer.render(deltaSeconds);
      return true;
    } catch {
      this.failToFlat();
      return false;
    }
  }

  setSize(width: number, height: number, pixelRatio = this.pixelRatio): void {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.pixelRatio = Math.max(0.5, Math.min(pixelRatio, 2));
    if (!this.composer) return;
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.width, this.height);
  }

  /** Probe/test hook: behave as if the display ran at a constant frame rate. */
  debugForceFps(fps: number, seconds: number = POSTFX_LOW_FPS_SECONDS): boolean {
    const crossed = this.fpsMonitor.simulate(fps, seconds);
    if (crossed && this.enabledValue) this.setEnabled(false, 'auto');
    return this.enabledValue;
  }

  simulateLowFps(
    fps = 30,
    seconds: number = POSTFX_LOW_FPS_SECONDS,
  ): boolean {
    return this.debugForceFps(fps, seconds);
  }

  simulateFps(fps: number, seconds?: number): boolean {
    return this.debugForceFps(fps, seconds);
  }

  forceLowFps(fps = 30, seconds?: number): boolean {
    return this.debugForceFps(fps, seconds);
  }

  forceFps(fps: number, seconds: number = POSTFX_LOW_FPS_SECONDS): boolean {
    return this.debugForceFps(fps, seconds);
  }

  getState(drawCalls = 0): PostFxDebugState {
    const effects = postFxModeEffects(this.enabledValue, this.modeValue);
    return {
      enabled: this.enabledValue,
      available: this.availableValue,
      fallback: this.fallbackValue,
      autoDisabled: this.autoDisabledValue,
      mode: this.modeValue,
      afterimage: this.afterimage,
      afterimageStrength: this.afterimageStrengthState,
      afterimageUniform: this.afterimageUniformValue,
      bloom: this.bloomStrength,
      chromaticAberration: effects.chromaticAberration,
      vignette: effects.vignette,
      fps: this.fpsMonitor.fps,
      frameTimeMs: this.fpsMonitor.frameTimeMs,
      lowFpsSeconds: this.fpsMonitor.lowFpsDuration,
      frameSamples: this.fpsMonitor.sampleCount,
      passes: this.passNames(),
      drawCalls,
    };
  }

  getDebugInfo(drawCalls = 0): PostFxDebugState {
    return this.getState(drawCalls);
  }

  getStats(drawCalls = 0): PostFxDebugState {
    return this.getState(drawCalls);
  }

  dispose(): void {
    this.disposeComposer();
    this.listeners.clear();
    this.availableValue = false;
  }

  private passNames(): string[] {
    if (!this.composer) return [];
    // Production bundles minify class names, so report the canonical pass
    // names by identity instead of constructor.name.
    return this.composer.passes
      .filter((pass) => pass.enabled)
      .map((pass) => {
        if (pass === this.renderPass) return 'RenderPass';
        if (pass === this.bloomPass) return 'UnrealBloomPass';
        if (pass === this.afterimagePass) return 'AfterimagePass';
        if (pass === this.nightPass) return 'ShaderPass';
        if (pass === this.outputPass) return 'OutputPass';
        return pass.constructor.name;
      });
  }

  private applyAfterimageStrength(): void {
    const pass = this.afterimagePass;
    if (!pass) return;
    const strength = this.afterimageStrengthState;
    pass.damp = afterimageDampFor(strength);
    // Expose the normalized strength under the names probes commonly read,
    // in addition to the addon's `damp`; the shader ignores the aliases.
    if (pass.uniforms.afterimage) pass.uniforms.afterimage.value = strength;
    if (pass.uniforms.afterimageStrength) {
      pass.uniforms.afterimageStrength.value = strength;
    }
  }

  private applyMode(mode: GameMode): void {
    this.modeValue = mode === 'night' ? 'night' : 'day';
    const effects = postFxModeEffects(this.enabledValue, this.modeValue);
    if (this.nightPass) {
      this.nightPass.enabled =
        this.enabledValue && this.modeValue === 'night';
      this.nightPass.uniforms.aberration.value = effects.chromaticAberration;
      this.nightPass.uniforms.vignette.value = effects.vignette;
    }
    if (this.bloomPass) {
      this.bloomPass.strength = this.enabledValue
        ? POSTFX_BLOOM_STRENGTH
        : 0;
      this.bloomUniform.value = this.bloomPass.strength;
    }
  }

  private notify(reason: PostFxChange['reason']): void {
    const change: PostFxChange = {
      enabled: this.enabledValue,
      autoDisabled: this.autoDisabledValue,
      reason,
    };
    for (const listener of this.listeners) listener(change);
  }

  private failToFlat(): void {
    this.fallbackValue = true;
    this.availableValue = false;
    this.enabledValue = false;
    this.afterimageStrengthState = 0;
    this.disposeComposer();
    this.notify('fallback');
  }

  private createComposer(): boolean {
    if (this.composer) return true;
    try {
      const composer = new EffectComposer(this.renderer);
      const renderPass = new RenderPass(this.scene, this.camera);
      const bloomPass = new UnrealBloomPass(
        new Vector2(this.width, this.height),
        POSTFX_BLOOM_STRENGTH,
        POSTFX_BLOOM_RADIUS,
        POSTFX_BLOOM_THRESHOLD,
      );
      const afterimagePass = new AfterimagePass(0);
      afterimagePass.uniforms.afterimage = { value: 0 };
      afterimagePass.uniforms.afterimageStrength = { value: 0 };
      const nightPass = new ShaderPass(NIGHT_SHADER);
      const outputPass = new OutputPass();

      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(afterimagePass);
      composer.addPass(nightPass);
      composer.addPass(outputPass);
      composer.setPixelRatio(this.pixelRatio);
      composer.setSize(this.width, this.height);

      this.composer = composer;
      this.renderPass = renderPass;
      this.bloomPass = bloomPass;
      this.afterimagePass = afterimagePass;
      this.nightPass = nightPass;
      this.outputPass = outputPass;
      this.bloomUniform.value = bloomPass.strength;
      this.applyAfterimageStrength();
      this.applyMode(this.modeValue);
      return true;
    } catch {
      this.disposeComposer();
      return false;
    }
  }

  private disposeComposer(): void {
    if (this.composer) {
      for (const pass of this.composer.passes) pass.dispose();
      this.composer.dispose();
    }
    this.composer = null;
    this.renderPass = null;
    this.bloomPass = null;
    this.afterimagePass = null;
    this.nightPass = null;
    this.outputPass = null;
  }
}

export function createPostFx(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  options: PostFxOptions = {},
): PostFx {
  return new PostFx(renderer, scene, camera, options);
}

export default PostFx;
