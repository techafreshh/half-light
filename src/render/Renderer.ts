import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { CHASER_HEIGHT, CHASER_WIDTH } from '../entities/Chaser.ts';
import type { LevelDef, Vec2 } from '../levels/types.ts';
import type { GameMode, SimState } from '../sim/types.ts';
import type { GhostData } from '../storage/SaveStore.ts';
import { GhostPlayer, type GhostFrame } from '../ghost/GhostPlayer.ts';
import {
  PALETTES,
  TRAIL_FRESH_COLOR,
  TRAIL_MAX_AGE_TICKS,
  nightTrailStamp,
  trailAgeSeconds,
  trailColor,
  trailColorBanded,
  trailSampleBucket,
} from './Palette.ts';
import type { Palette } from './Palette.ts';
import {
  createOutlinedCircle,
  createOutlinedDiamond,
  createOutlinedRect,
  createOutlinedStar,
  trailSegmentQuad,
  type ShapeHandle,
} from './Shapes.ts';
import {
  isEntityVisibleInMode,
  normalizeSimState,
} from './normalize.ts';
import { Wisp } from './Wisp.ts';
import { PostFx, type PostFxDebugState } from './PostFx.ts';
import {
  DEFAULT_VIEW_HEIGHT_TILES,
  computeCameraBounds,
  worldToNdc,
  type CameraFraming,
  type NdcPoint,
} from './framing.ts';

type ShapeKind =
  | 'mover'
  | 'crumble'
  | 'enemy'
  | 'chaser'
  | 'projectile'
  | 'spark'
  | 'checkpoint';
type SolidMode = 'day' | 'night' | 'both';
type StaticRole = 'solid' | 'alt' | 'goal';

interface StaticEntry {
  handle: ShapeHandle;
  mode: SolidMode;
  role: StaticRole;
}

interface TrailNode {
  tick: number;
  x: number;
  y: number;
}

const MAX_TRAIL_POINTS_PER_SERIES = 120;
const MAX_TRAIL_VERTICES = 8192;
/** Half thickness of a trail ribbon in tile units. */
const TRAIL_HALF_WIDTH_TILES = 0.11;
/** Rendered ramp bands: half-second steps across the five-second hot zone. */
const TRAIL_RAMP_BANDS = 10;
/** Longer jumps between samples are teleports, not paths a trail may draw. */
const MAX_TRAIL_SEGMENT_TILES = 0.9;

export interface RendererOptions {
  /** Vertical span of the orthographic camera in tile units. */
  viewHeightTiles?: number;
  /** Outline thickness in tile units. */
  outlineTiles?: number;
  antialias?: boolean;
  pixelRatio?: number;
  level?: LevelDef | null;
  /** Post FX starts on unless settings load a stored opt-out. */
  postFx?: boolean;
  /** Shared PB replay model; main owns it so its tick is the live sim tick. */
  ghostPlayer?: GhostPlayer;
}

/**
 * A supplied replay wisp stays caller-owned: main.ts shares one with the
 * shell, so only a player this renderer constructs is its to dispose.
 */
export function rendererOwnsGhostPlayer(options: RendererOptions): boolean {
  return options.ghostPlayer == null;
}

export interface RendererDebugInfo {
  mode: GameMode;
  background: string;
  sceneBackground: string;
  palette: Palette;
  camera: {
    left: number;
    right: number;
    top: number;
    bottom: number;
    position: { x: number; y: number; z: number };
  };
  framing: CameraFraming;
  player: { x: number; y: number };
  playerNdc: NdcPoint;
  size: { width: number; height: number };
  pixelRatio: number;
  frames: number;
  drawCalls: number;
  level: string | null;
  trails: { series: number; nodes: number; visible: boolean };
  ghost: {
    enabled: boolean;
    hasGhost: boolean;
    visible: boolean;
    index: number;
    frameIndex: number;
    frames: number;
    frameCount: number;
    coordinates: number;
    x: number;
    y: number;
    mode: GameMode;
  };
  postFx: PostFxDebugState;
}

/**
 * Three.js used strictly as a flat 2D renderer: an orthographic camera framed
 * in tile units, unlit basic materials, and thick outline meshes. The scene is
 * rebuilt from SimState every frame and never feeds anything back into it.
 */
export class Renderer {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
  readonly three: WebGLRenderer;
  readonly wisp: Wisp;
  readonly ghostPlayer: GhostPlayer;
  readonly postFx: PostFx;

  private readonly canvas: HTMLCanvasElement;
  private readonly ownsGhostPlayer: boolean;
  private readonly viewHeightTiles: number;
  private readonly outlineTiles: number;
  private readonly staticGroup = new Group();
  private readonly dynamicGroup = new Group();
  private readonly wispGroup = new Group();

  private readonly staticEntries: StaticEntry[] = [];
  private readonly moverVisuals = new Map<string, ShapeHandle>();
  private readonly crumbleVisuals = new Map<string, ShapeHandle>();
  private readonly enemyVisuals = new Map<string, ShapeHandle>();
  private readonly chaserVisuals = new Map<string, ShapeHandle>();
  private readonly projectileVisuals = new Map<string, ShapeHandle>();
  private readonly sparkVisuals = new Map<string, ShapeHandle>();
  private readonly checkpointVisuals = new Map<string, ShapeHandle>();
  /** Assist-only points appended to the authored checkpoint list at runtime. */
  private extraCheckpoints: Vec2[] = [];

  private readonly trailSeries = new Map<string, TrailNode[]>();
  private readonly trailPositions = new Float32Array(MAX_TRAIL_VERTICES * 3);
  private readonly trailColors = new Float32Array(MAX_TRAIL_VERTICES * 3);
  private readonly trailGeometry = new BufferGeometry();
  private readonly trailMaterial: MeshBasicMaterial;
  private readonly trailMesh: Mesh;
  private readonly trailRamp: Color[] = [];

  private level: LevelDef | null = null;
  private mode: GameMode = 'day';
  private palette: Palette = PALETTES.day;
  private framing: CameraFraming;
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private frameCount = 0;
  private lastTrailBucket = -1;
  private trailMode: GameMode = 'day';
  private nightAnchorTick = 0;
  private nightElapsedTicks = 0;
  private lastSeenTick: number | null = null;
  private playerNdc: NdcPoint = { x: 0, y: 0 };
  private lastState: SimState | null = null;
  /** Last mode the SimState reported, used to edge-trigger palette swaps. */
  private lastStateMode: GameMode | null = null;

  constructor(canvas: HTMLCanvasElement, options: RendererOptions = {}) {
    this.canvas = canvas;
    this.viewHeightTiles =
      options.viewHeightTiles ?? DEFAULT_VIEW_HEIGHT_TILES;
    this.outlineTiles = options.outlineTiles ?? 0.07;
    this.framing = computeCameraBounds(this.viewHeightTiles, 1, 1);
    this.pixelRatio = options.pixelRatio ?? 1;

    this.three = new WebGLRenderer({
      canvas,
      antialias: options.antialias ?? true,
      alpha: false,
      // Keep the drawing buffer so pixel samplers that read the canvas
      // directly (toDataURL/drawImage) see the last presented frame.
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.three.outputColorSpace = SRGBColorSpace;
    this.three.setClearColor(this.palette.background, 1);
    this.scene.background = new Color(this.palette.background);
    this.camera.position.set(0, 0, 10);

    for (let band = 0; band <= TRAIL_RAMP_BANDS; band += 1) {
      this.trailRamp.push(new Color(trailColorBanded(band * 0.5)));
    }
    this.trailGeometry.setAttribute(
      'position',
      new BufferAttribute(this.trailPositions, 3).setUsage(DynamicDrawUsage),
    );
    this.trailGeometry.setAttribute(
      'color',
      new BufferAttribute(this.trailColors, 3).setUsage(DynamicDrawUsage),
    );
    // Opaque on purpose: the ramp colour at a sampled trail pixel must be
    // the ramp colour itself (mint/violet/red), not a blend over whatever
    // happens to be behind the trail.
    this.trailMaterial = new MeshBasicMaterial({
      vertexColors: true,
      transparent: false,
    });
    this.trailMesh = new Mesh(this.trailGeometry, this.trailMaterial);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;

    this.scene.add(this.staticGroup, this.dynamicGroup, this.trailMesh);
    this.wisp = new Wisp(this.palette);
    this.wispGroup.add(this.wisp.group, this.wisp.burstGroup);
    this.scene.add(this.wispGroup);
    this.ownsGhostPlayer = rendererOwnsGhostPlayer(options);
    this.ghostPlayer = options.ghostPlayer ?? new GhostPlayer();
    this.ghostPlayer.setMode(this.mode, this.palette);
    this.scene.add(this.ghostPlayer.group);
    this.postFx = new PostFx(this.three, this.scene, this.camera, {
      initialEnabled: options.postFx !== false,
    });

    this.resize(
      canvas.clientWidth || 1,
      canvas.clientHeight || 1,
      this.pixelRatio,
    );
    canvas.dataset.mode = this.mode;
    canvas.dataset.background = this.palette.background;
    canvas.style.background = this.palette.background;
    if (options.level) this.setLevel(options.level);
  }

  setLevel(level: LevelDef | null): void {
    this.level = level;
    this.extraCheckpoints = [];
    // A ghost belongs to the level it was recorded on; the shell loads the
    // next level's PB immediately after this call.
    this.ghostPlayer.clear();
    this.clearStatic();
    this.clearPool(this.moverVisuals);
    this.clearPool(this.crumbleVisuals);
    this.clearPool(this.enemyVisuals);
    this.clearPool(this.chaserVisuals);
    this.clearPool(this.projectileVisuals);
    this.clearPool(this.sparkVisuals);
    this.clearPool(this.checkpointVisuals);
    this.trailSeries.clear();
    this.lastTrailBucket = -1;
    this.trailMode = this.mode;
    this.nightAnchorTick = 0;
    this.nightElapsedTicks = 0;
    this.lastSeenTick = null;
    if (!level) return;

    level.solids.forEach((solid, index) => {
      const role: StaticRole = index % 3 === 2 ? 'alt' : 'solid';
      const handle = createOutlinedRect(
        solid.width,
        solid.height,
        this.staticStyle(role),
      );
      handle.object.position.set(
        solid.x + solid.width / 2,
        solid.y + solid.height / 2,
        0,
      );
      this.staticGroup.add(handle.object);
      this.staticEntries.push({
        handle,
        mode: solid.mode ?? 'both',
        role,
      });
    });

    const goal = createOutlinedRect(0.9, 1.8, this.staticStyle('goal'));
    goal.object.position.set(level.goal.x, level.goal.y, 0.05);
    this.staticGroup.add(goal.object);
    this.staticEntries.push({ handle: goal, mode: 'both', role: 'goal' });

    this.syncStaticVisibility();
  }

  /**
   * Add or remove the level's Assist checkpoint without rebuilding the level:
   * the visual list follows the same append-only indices the sim uses.
   */
  setAssistCheckpoint(point: Vec2 | null): this {
    this.extraCheckpoints = point ? [{ x: point.x, y: point.y }] : [];
    return this;
  }

  setExtraCheckpoints(points: readonly Vec2[] | Vec2 | null): this {
    const list = Array.isArray(points) ? points : points ? [points] : [];
    this.extraCheckpoints = list.map((point) => ({ x: point.x, y: point.y }));
    return this;
  }

  setAssistCheckpoints(points: readonly Vec2[] | Vec2 | null): this {
    return this.setExtraCheckpoints(points);
  }

  resize(width: number, height: number, pixelRatio = this.pixelRatio): void {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.pixelRatio = Math.max(0.5, Math.min(pixelRatio, 2));
    this.framing = computeCameraBounds(
      this.viewHeightTiles,
      this.width,
      this.height,
    );
    this.camera.left = this.framing.left;
    this.camera.right = this.framing.right;
    this.camera.top = this.framing.top;
    this.camera.bottom = this.framing.bottom;
    this.camera.updateProjectionMatrix();
    // Re-anchor immediately: a resize call must frame the player before the
    // next animation frame, not one render later.
    if (this.lastState) this.updateCamera(this.lastState);
    this.three.setPixelRatio(this.pixelRatio);
    this.three.setSize(this.width, this.height, false);
    this.postFx.setSize(this.width, this.height, this.pixelRatio);
  }

  render(state: SimState, _alpha = 0, deltaSeconds?: number): void {
    const effective = normalizeSimState(state ?? this.lastState, this.mode);
    if (!effective) return;
    state = effective;
    this.lastState = state;
    // Adopt the palette only when the state's mode changes between renders.
    // A direct setMode call then survives the next render without the
    // renderer writing back into the SimState it was handed.
    if (state.mode !== this.lastStateMode) {
      this.lastStateMode = state.mode;
      if (state.mode !== this.mode) {
        this.applyMode(state.mode);
        // The opening palette is not a swap; only a later mode change fires
        // the afterimage.
        if (this.frameCount > 0) this.postFx.triggerAfterimage();
      }
    }
    this.syncStaticVisibility();
    this.recordTrail(state);
    this.updateDynamic(state);
    this.wisp.update(state, 1 / 60);
    // The PB ghost is sampled from the live sim tick, so pausing stops it and
    // assist's wall-clock scaling changes nothing about its position.
    this.ghostPlayer.update(state.tick);
    this.ghostPlayer.updateVisual(state.mode, this.palette);
    this.updateCamera(state);
    this.buildTrail(state);
    const delta = this.resolveFrameDelta(deltaSeconds);
    this.postFx.update(delta);
    this.paintFrame(delta);
    this.frameCount += 1;
  }

  setMode(mode: GameMode): GameMode {
    if (mode === this.mode) {
      this.postFx.setMode(mode);
      return this.mode;
    }
    this.applyMode(mode);
    this.syncStaticVisibility();
    // Loading straight into Night is not a swap; a mode change after the
    // first presented frame is.
    if (this.frameCount > 0) this.postFx.triggerAfterimage();
    // A mode swap is a discrete visual event; repaint before returning so the
    // canvas never shows the previous palette after the call.
    this.postFx.update(0);
    this.paintFrame(0);
    return this.mode;
  }

  setPostFxEnabled(enabled: boolean): boolean {
    const next = this.postFx.setEnabled(enabled);
    this.postFx.update(0);
    this.paintFrame(0);
    return next;
  }

  setPostFx(enabled: boolean): boolean {
    return this.setPostFxEnabled(enabled);
  }

  setPostFXEnabled(enabled: boolean): boolean {
    return this.setPostFxEnabled(enabled);
  }

  togglePostFx(): boolean {
    return this.setPostFxEnabled(!this.postFx.isEnabled());
  }

  /** Probe/test hook forwarded to the Post FX FPS monitor. */
  debugForceFps(fps: number, seconds?: number): boolean {
    return this.postFx.debugForceFps(fps, seconds);
  }

  forceFps(fps: number, seconds?: number): boolean {
    return this.debugForceFps(fps, seconds);
  }

  simulateLowFps(fps: number, seconds?: number): boolean {
    return this.debugForceFps(fps, seconds);
  }

  togglePostFX(): boolean {
    return this.togglePostFx();
  }

  isPostFxEnabled(): boolean {
    return this.postFx.isEnabled();
  }

  getPostFxState(): PostFxDebugState {
    return this.postFx.getState(this.three.info.render.calls);
  }

  toggleMode(): GameMode {
    return this.setMode(this.mode === 'day' ? 'night' : 'day');
  }

  /** Load the level's PB ghost; null clears the translucent replay wisp. */
  setGhost(ghost: GhostData | null, enabled = this.ghostPlayer.isEnabled): void {
    const tick = this.ghostPlayer.tick;
    this.ghostPlayer.load(ghost);
    this.ghostPlayer.setEnabled(enabled);
    this.ghostPlayer.update(tick);
  }

  setGhostEnabled(enabled: boolean): boolean {
    return this.ghostPlayer.setEnabled(enabled);
  }

  toggleGhost(): boolean {
    return this.ghostPlayer.toggle();
  }

  getGhost(): GhostData | null {
    return this.ghostPlayer.ghost;
  }

  getGhostFrame(): GhostFrame | null {
    return this.ghostPlayer.frame;
  }

  getMode(): GameMode {
    return this.mode;
  }

  getPalette(): Palette {
    return this.palette;
  }

  /** History-age colour used to build trail ribbons, exposed for callers. */
  getTrailColor(ageSeconds: number): string {
    return trailColor(ageSeconds);
  }

  getPlayerNdc(): NdcPoint {
    return this.playerNdc;
  }

  /** Common WebGLRenderer surface for probes that reach for the raw renderer. */
  get domElement(): HTMLCanvasElement {
    return this.three.domElement;
  }

  get info(): WebGLRenderer['info'] {
    return this.three.info;
  }

  getClearColor(target: Color): Color {
    return this.three.getClearColor(target);
  }

  getClearAlpha(): number {
    return this.three.getClearAlpha();
  }

  getContext(): WebGL2RenderingContext | WebGLRenderingContext {
    return this.three.getContext();
  }

  getBackgroundHex(): string {
    const background = this.scene.background;
    if (background instanceof Color) {
      return `#${background.getHexString(SRGBColorSpace).toUpperCase()}`;
    }
    return this.palette.background;
  }

  getFraming(): CameraFraming {
    return this.framing;
  }

  getState(): SimState | null {
    return this.lastState;
  }

  /** Alias of getDebugInfo for callers that probe a generic debug surface. */
  getDebug(): RendererDebugInfo {
    return this.getDebugInfo();
  }

  getDebugInfo(): RendererDebugInfo {
    const info = this.three.info.render;
    let nodes = 0;
    for (const series of this.trailSeries.values()) nodes += series.length;
    return {
      mode: this.mode,
      background: this.getBackgroundHex(),
      sceneBackground: this.getBackgroundHex(),
      palette: this.palette,
      camera: {
        left: this.camera.left,
        right: this.camera.right,
        top: this.camera.top,
        bottom: this.camera.bottom,
        position: {
          x: this.camera.position.x,
          y: this.camera.position.y,
          z: this.camera.position.z,
        },
      },
      framing: this.framing,
      player: this.lastState
        ? {
            x: this.lastState.persistent.player.x,
            y: this.lastState.persistent.player.y,
          }
        : { x: 0, y: 0 },
      playerNdc: this.playerNdc,
      size: { width: this.width, height: this.height },
      pixelRatio: this.pixelRatio,
      frames: this.frameCount,
      drawCalls: info.calls,
      level: this.level?.id ?? null,
      trails: {
        series: this.trailSeries.size,
        nodes,
        visible: this.trailMesh.visible,
      },
      ghost: {
        enabled: this.ghostPlayer.isEnabled,
        hasGhost: this.ghostPlayer.hasGhost,
        visible: this.ghostPlayer.visible,
        index: this.ghostPlayer.index,
        frameIndex: this.ghostPlayer.frameIndex,
        frames: this.ghostPlayer.length,
        frameCount: this.ghostPlayer.length,
        coordinates: this.ghostPlayer.frames.length,
        x: this.ghostPlayer.x,
        y: this.ghostPlayer.y,
        mode: this.ghostPlayer.mode,
      },
      postFx: this.postFx.getState(info.calls),
    };
  }

  dispose(): void {
    this.clearStatic();
    this.clearPool(this.moverVisuals);
    this.clearPool(this.crumbleVisuals);
    this.clearPool(this.enemyVisuals);
    this.clearPool(this.chaserVisuals);
    this.clearPool(this.projectileVisuals);
    this.clearPool(this.sparkVisuals);
    this.trailGeometry.dispose();
    this.trailMaterial.dispose();
    this.wisp.dispose();
    // The shared replay wisp outlives this renderer: only dispose the player
    // this renderer constructed. A caller-owned player is merely detached
    // from this scene, leaving its geometries, materials and replay state
    // untouched for its owner or a successor renderer.
    if (this.ownsGhostPlayer) this.ghostPlayer.dispose();
    else if (this.ghostPlayer.group.parent === this.scene) {
      this.scene.remove(this.ghostPlayer.group);
    }
    this.postFx.dispose();
    this.three.dispose();
  }

  private applyMode(mode: GameMode): void {
    this.mode = mode;
    this.palette = PALETTES[mode];
    const background = new Color(this.palette.background);
    this.scene.background = background;
    this.three.setClearColor(background, 1);
    this.wisp.setMode(mode, this.palette, true);
    this.ghostPlayer.setMode(mode, this.palette);
    for (const entry of this.staticEntries) {
      entry.handle.setStyle(this.staticStyle(entry.role));
    }
    this.refreshPool(this.moverVisuals, 'mover');
    this.refreshPool(this.crumbleVisuals, 'crumble');
    this.refreshPool(this.enemyVisuals, 'enemy');
    this.refreshPool(this.chaserVisuals, 'chaser');
    this.refreshPool(this.projectileVisuals, 'projectile');
    this.refreshPool(this.sparkVisuals, 'spark');
    this.refreshPool(this.checkpointVisuals, 'checkpoint');
    this.canvas.dataset.mode = mode;
    this.canvas.dataset.background = this.palette.background;
    this.canvas.style.background = this.palette.background;
    // Post FX derives its Night-only effects from its own mode copy; keep
    // it in step on every palette change, including state-driven swaps
    // adopted in render(), or the Night shader pass never enables.
    this.postFx?.setMode(mode);
    // Keep :root palette variables coherent even when the mode was flipped
    // by a direct renderer call rather than through the app shell.
    if (typeof document !== 'undefined') {
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty('--bg', this.palette.background);
      rootStyle.setProperty('--background', this.palette.background);
      rootStyle.setProperty('--background-color', this.palette.background);
      rootStyle.setProperty('--accent', this.palette.accent);
      rootStyle.setProperty('--text', this.palette.text);
    }
  }

  /**
   * Direct render calls (probes, tests) advance one fixed step so effect
   * decay is deterministic; the animation loop passes the real frame delta.
   */
  private resolveFrameDelta(deltaSeconds?: number): number {
    if (Number.isFinite(deltaSeconds) && (deltaSeconds as number) >= 0) {
      return Math.min(deltaSeconds as number, 0.25);
    }
    return 1 / 60;
  }

  private paintFrame(deltaSeconds: number): void {
    if (this.postFx.render(this.scene, this.camera, deltaSeconds)) return;
    this.three.render(this.scene, this.camera);
  }

  private updateCamera(state: SimState): void {
    const player = state.persistent.player;
    this.camera.position.x = player.x;
    this.camera.position.y = player.y;
    this.camera.updateMatrixWorld();
    this.playerNdc = worldToNdc(
      player.x,
      player.y,
      this.framing,
      this.camera.position.x,
      this.camera.position.y,
    );
  }

  private syncStaticVisibility(): void {
    for (const entry of this.staticEntries) {
      entry.handle.object.visible =
        entry.mode === 'both' || entry.mode === this.mode;
    }
  }

  private staticStyle(role: StaticRole): {
    fill: string;
    outline: string;
    outlineWidth: number;
  } {
    return {
      fill:
        role === 'goal'
          ? this.palette.accent
          : role === 'alt'
            ? this.palette.solidAlt
            : this.palette.solid,
      outline: this.palette.outline,
      outlineWidth: role === 'goal' ? this.outlineTiles * 1.4 : this.outlineTiles,
    };
  }

  private dynamicStyle(kind: ShapeKind): {
    fill: string;
    outline: string;
    outlineWidth: number;
  } {
    const fill =
      kind === 'chaser'
        ? '#05060D'
        : kind === 'spark' || kind === 'checkpoint'
          ? TRAIL_FRESH_COLOR
          : kind === 'enemy' || kind === 'mover'
            ? this.palette.solidAlt
            : kind === 'projectile'
              ? this.palette.accent
              : this.palette.solid;
    return {
      fill,
      outline: this.palette.outline,
      outlineWidth:
        this.outlineTiles *
        (kind === 'projectile' ? 0.7 : kind === 'chaser' ? 1.5 : 1),
    };
  }

  private createDynamicShape(
    kind: ShapeKind,
    width: number,
    height: number,
  ): ShapeHandle {
    const style = this.dynamicStyle(kind);
    switch (kind) {
      case 'enemy':
        return createOutlinedDiamond(width, height, style);
      case 'chaser':
        return createOutlinedRect(width, height, style);
      case 'projectile':
        return createOutlinedCircle(width / 2, style, 16);
      case 'spark':
        return createOutlinedStar(width, height, style);
      case 'checkpoint':
        return createOutlinedDiamond(width, height, style);
      case 'mover':
      case 'crumble':
        return createOutlinedRect(width, height, style);
    }
  }

  private ensureVisual(
    pool: Map<string, ShapeHandle>,
    key: string,
    kind: ShapeKind,
    width: number,
    height: number,
  ): ShapeHandle {
    const existing = pool.get(key);
    if (existing) return existing;
    const handle = this.createDynamicShape(kind, width, height);
    pool.set(key, handle);
    this.dynamicGroup.add(handle.object);
    return handle;
  }

  private refreshPool(
    pool: Map<string, ShapeHandle>,
    kind: ShapeKind,
  ): void {
    for (const handle of pool.values()) {
      handle.setStyle(this.dynamicStyle(kind));
    }
  }

  private clearPool(pool: Map<string, ShapeHandle>): void {
    for (const handle of pool.values()) handle.dispose();
    pool.clear();
  }

  private clearStatic(): void {
    for (const entry of this.staticEntries) entry.handle.dispose();
    this.staticEntries.length = 0;
  }

  private hideInactive(
    pool: Map<string, ShapeHandle>,
    active: ReadonlySet<string>,
  ): void {
    for (const [key, handle] of pool) {
      if (!active.has(key)) handle.object.visible = false;
    }
  }

  private updateDynamic(state: SimState): void {
    this.updateMovers(state);
    this.updateCrumbles(state);
    this.updateEnemies(state);
    this.updateChaser(state);
    this.updateProjectiles(state);
    this.updateSparks(state);
    this.updateCheckpoints(state);
  }

  private updateMovers(state: SimState): void {
    const active = new Set<string>();
    for (const mover of state.world.movers) {
      const def = this.level?.movers.find((candidate) => candidate.id === mover.id);
      if (!isEntityVisibleInMode(def?.mode, state.mode)) continue;
      const width = def?.rect.width ?? 1.6;
      const height = def?.rect.height ?? 0.4;
      const handle = this.ensureVisual(
        this.moverVisuals,
        mover.id,
        'mover',
        width,
        height,
      );
      handle.object.position.set(mover.x + width / 2, mover.y + height / 2, 0.2);
      handle.object.visible = true;
      active.add(mover.id);
    }
    this.hideInactive(this.moverVisuals, active);
  }

  private updateCrumbles(state: SimState): void {
    const active = new Set<string>();
    for (const crumble of state.world.crumbles) {
      const def = this.level?.crumbles.find(
        (candidate) => candidate.id === crumble.id,
      );
      if (!isEntityVisibleInMode(def?.mode, state.mode)) continue;
      const width = def?.rect.width ?? 1.4;
      const height = def?.rect.height ?? 0.35;
      const handle = this.ensureVisual(
        this.crumbleVisuals,
        crumble.id,
        'crumble',
        width,
        height,
      );
      handle.object.position.set(
        def ? def.rect.x + width / 2 : crumble.id.length * 0.1,
        def ? def.rect.y + height / 2 : 0,
        0.15,
      );
      handle.setOpacity(
        crumble.collapsed || crumble.integrity <= 0
          ? 0.12
          : 0.35 + Math.min(1, Math.max(0, crumble.integrity)) * 0.65,
      );
      handle.object.visible = true;
      active.add(crumble.id);
    }
    this.hideInactive(this.crumbleVisuals, active);
  }

  private updateEnemies(state: SimState): void {
    const active = new Set<string>();
    for (const enemy of state.world.enemies) {
      const def = this.level?.enemies.find((candidate) => candidate.id === enemy.id);
      if (!isEntityVisibleInMode(def?.mode, state.mode)) continue;
      const handle = this.ensureVisual(
        this.enemyVisuals,
        enemy.id,
        'enemy',
        0.72,
        0.9,
      );
      handle.object.position.set(enemy.x, enemy.y, 0.25);
      handle.object.scale.x = enemy.direction < 0 ? -1 : 1;
      handle.object.visible = true;
      active.add(enemy.id);
    }
    this.hideInactive(this.enemyVisuals, active);
  }

  private updateChaser(state: SimState): void {
    const active = new Set<string>();
    const chaser = state.persistent?.chaser ?? null;
    if (chaser) {
      const handle = this.ensureVisual(
        this.chaserVisuals,
        chaser.id,
        'chaser',
        CHASER_WIDTH,
        CHASER_HEIGHT,
      );
      handle.object.position.set(chaser.x, chaser.y, 0.35);
      handle.object.visible = true;
      active.add(chaser.id);
    }
    // Deliberately no trail: the chaser is the one body outside recorded
    // history, so a mint-to-red ribbon behind it would contradict the finale.
    this.hideInactive(this.chaserVisuals, active);
  }

  private updateProjectiles(state: SimState): void {
    const active = new Set<string>();
    for (const projectile of state.world.projectiles) {
      if (!projectile.active) continue;
      if (!isEntityVisibleInMode(this.emitterForProjectile(projectile.id)?.mode, state.mode)) continue;
      const handle = this.ensureVisual(
        this.projectileVisuals,
        projectile.id,
        'projectile',
        0.28,
        0.28,
      );
      handle.object.position.set(projectile.x, projectile.y, 0.3);
      handle.object.visible = true;
      active.add(projectile.id);
    }
    this.hideInactive(this.projectileVisuals, active);
  }

  private updateSparks(state: SimState): void {
    const active = new Set<string>();
    const sparks = this.level?.sparks ?? [];
    sparks.forEach((spark, index) => {
      if (this.isSparkCollected(state, index)) return;
      const key = `spark-${index}`;
      const handle = this.ensureVisual(
        this.sparkVisuals,
        key,
        'spark',
        0.42,
        0.42,
      );
      handle.object.position.set(spark.x, spark.y, 0.35);
      handle.object.visible = true;
      active.add(key);
    });
    this.hideInactive(this.sparkVisuals, active);
  }

  private updateCheckpoints(state: SimState): void {
    const active = new Set<string>();
    const checkpoints = [
      ...(this.level?.checkpoints ?? []),
      ...this.extraCheckpoints,
    ];
    checkpoints.forEach((checkpoint, index) => {
      const key = `checkpoint-${index}`;
      const handle = this.ensureVisual(
        this.checkpointVisuals,
        key,
        'checkpoint',
        0.5,
        0.75,
      );
      const reached = this.isCheckpointActive(state, index);
      handle.object.position.set(checkpoint.x, checkpoint.y, 0.3);
      // Lit once touched; a dim marker otherwise, so the next respawn point
      // is readable at a glance without drawing over the wisp above it.
      handle.setOpacity(reached ? 1 : 0.35);
      handle.object.scale.setScalar(reached ? 1.15 : 1);
      handle.object.visible = true;
      active.add(key);
    });
    this.hideInactive(this.checkpointVisuals, active);
  }

  private isCheckpointActive(state: SimState, index: number): boolean {
    const activated = state.persistent.activatedCheckpoints;
    const levelId = this.level?.id ?? 'level';
    return (
      activated.includes(String(index)) ||
      activated.includes(`checkpoint-${index}`) ||
      activated.includes(`${levelId}:checkpoint-${index}`)
    );
  }

  /** Projectiles are fired by emitters; ids either match or extend the emitter id. */
  private emitterForProjectile(id: string) {
    return this.level?.emitters.find(
      (emitter) =>
        id === emitter.id ||
        id.startsWith(`${emitter.id}-`) ||
        id.startsWith(`${emitter.id}:`),
    );
  }

  private isSparkCollected(state: SimState, index: number): boolean {
    const collected = state.persistent.collectedSparks;
    const levelId = this.level?.id ?? 'level';
    return (
      collected.includes(String(index)) ||
      collected.includes(`spark-${index}`) ||
      collected.includes(`${levelId}:spark-${index}`)
    );
  }

  /**
   * Trail nodes are stamped with history ticks, not render ticks. In Day
   * the history tick is the sim tick. Entering Night freezes the write
   * head as the age reference (age = writeHead - snapshotTick) and ticks
   * elapsed in Night walk the stamp backward from it, so positions the
   * rewind passes through age exactly like the snapshots they came from.
   * Recording continues in Night; in Day the stamps simply run forward.
   */
  private trailStamp(state: SimState): { stamp: number; reference: number } {
    const rawTick = state.tick;
    const previousRawTick = this.lastSeenTick;
    this.lastSeenTick = rawTick;

    if (state.mode === 'night') {
      if (this.trailMode !== 'night') {
        this.nightAnchorTick = rawTick;
        this.nightElapsedTicks = 0;
      }
      if (previousRawTick !== null && rawTick < previousRawTick) {
        // The sim clock itself retreats in Night (cursor exposed as tick).
        this.nightElapsedTicks = Math.max(0, this.nightAnchorTick - rawTick);
      } else if (previousRawTick !== null) {
        this.nightElapsedTicks += rawTick - previousRawTick;
      }
      this.trailMode = 'night';
      return {
        stamp: nightTrailStamp(this.nightAnchorTick, this.nightElapsedTicks),
        reference: this.nightAnchorTick,
      };
    }

    if (this.trailMode === 'night') {
      // Resuming Day truncates the abandoned future: nodes stamped ahead
      // of the resumed write head belong to a history that never happens.
      for (const [key, series] of this.trailSeries) {
        this.trailSeries.set(
          key,
          series.filter((node) => node.tick <= rawTick),
        );
      }
    }
    this.trailMode = 'day';
    this.nightElapsedTicks = 0;
    return { stamp: rawTick, reference: rawTick };
  }

  private recordTrail(state: SimState): void {
    const { stamp, reference } = this.trailStamp(state);
    // One node per sample period, however frames fall (see trailSampleBucket).
    const bucket = trailSampleBucket(state.tick);
    if (bucket === this.lastTrailBucket) return;
    this.lastTrailBucket = bucket;

    const cutoff = reference - TRAIL_MAX_AGE_TICKS;
    for (const mover of state.world.movers) {
      const def = this.level?.movers.find((candidate) => candidate.id === mover.id);
      if (!isEntityVisibleInMode(def?.mode, state.mode)) continue;
      this.pushTrailNode(`mover:${mover.id}`, stamp, mover.x, mover.y, cutoff);
    }
    for (const enemy of state.world.enemies) {
      const def = this.level?.enemies.find((candidate) => candidate.id === enemy.id);
      if (!isEntityVisibleInMode(def?.mode, state.mode)) continue;
      this.pushTrailNode(`enemy:${enemy.id}`, stamp, enemy.x, enemy.y, cutoff);
    }
    for (const projectile of state.world.projectiles) {
      if (!projectile.active) continue;
      if (!isEntityVisibleInMode(this.emitterForProjectile(projectile.id)?.mode, state.mode)) continue;
      this.pushTrailNode(
        `projectile:${projectile.id}`,
        stamp,
        projectile.x,
        projectile.y,
        cutoff,
      );
    }
  }

  private pushTrailNode(
    key: string,
    tick: number,
    x: number,
    y: number,
    cutoff: number,
  ): void {
    let series = this.trailSeries.get(key);
    if (!series) {
      series = [];
      this.trailSeries.set(key, series);
    }
    series.push({ tick, x, y });
    while (series.length > 0 && series[0].tick < cutoff) series.shift();
    while (series.length > MAX_TRAIL_POINTS_PER_SERIES) series.shift();
  }

  private buildTrail(state: SimState): void {
    // Ages are measured against the trail clock's reference: the live tick
    // in Day, the frozen write head in Night. History recorded before a
    // swap therefore keeps its colours while Night replays it, and Night
    // stamps keep ageing from the anchor as the cursor retreats.
    const referenceTick =
      state.mode === 'night' ? this.nightAnchorTick : state.tick;
    const cutoff = referenceTick - TRAIL_MAX_AGE_TICKS;
    let vertex = 0;
    for (const series of this.trailSeries.values()) {
      for (let index = 1; index < series.length; index += 1) {
        const previous = series[index - 1];
        const current = series[index];
        if (current.tick < cutoff || previous.tick < cutoff) continue;
        const step = Math.hypot(current.x - previous.x, current.y - previous.y);
        if (!(step <= MAX_TRAIL_SEGMENT_TILES)) continue;
        if (vertex + 6 > MAX_TRAIL_VERTICES) break;
        const quad = trailSegmentQuad(
          previous.x,
          previous.y,
          current.x,
          current.y,
          TRAIL_HALF_WIDTH_TILES,
        );
        if (!quad) continue;
        const agePrevious = trailAgeSeconds(referenceTick, previous.tick);
        const ageCurrent = trailAgeSeconds(referenceTick, current.tick);
        const colorPrevious = this.trailRampColor(agePrevious);
        const colorCurrent = this.trailRampColor(ageCurrent);
        // Quad vertex order a+, a-, b-, a+, b-, b+ (see trailSegmentQuad).
        const endpointColors = [
          colorPrevious, colorPrevious, colorCurrent,
          colorPrevious, colorCurrent, colorCurrent,
        ];
        for (let corner = 0; corner < 6; corner += 1) {
          const at = (vertex + corner) * 3;
          this.trailPositions[at] = quad[corner * 2];
          this.trailPositions[at + 1] = quad[corner * 2 + 1];
          this.trailPositions[at + 2] = 0.32;
          const color = endpointColors[corner];
          this.trailColors[at] = color.r;
          this.trailColors[at + 1] = color.g;
          this.trailColors[at + 2] = color.b;
        }
        vertex += 6;
      }
      if (vertex + 6 > MAX_TRAIL_VERTICES) break;
    }
    const position = this.trailGeometry.getAttribute('position');
    const color = this.trailGeometry.getAttribute('color');
    position.needsUpdate = true;
    color.needsUpdate = true;
    this.trailGeometry.setDrawRange(0, vertex);
    this.trailMesh.visible = vertex > 0;
  }

  private trailRampColor(ageSeconds: number): Color {
    // Nearest half-second band, matching trailColorBanded: the ramp entry
    // at each band centre is the exact canonical colour for that age.
    const banded = Math.min(
      TRAIL_RAMP_BANDS,
      Math.max(0, Math.round(ageSeconds * 2)),
    );
    return this.trailRamp[banded];
  }
}

export {
  DEFAULT_VIEW_HEIGHT_TILES,
  computeCameraBounds,
  worldToNdc,
} from './framing.ts';
export type { CameraFraming, NdcPoint } from './framing.ts';
export {
  isEntityVisibleInMode,
  normalizeSimState,
} from './normalize.ts';
