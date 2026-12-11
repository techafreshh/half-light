import { inputActionsForKey, type InputAction } from './game/Input';
import { startLoop } from './game/Loop';
import type { LevelDef } from './levels/types';
import {
  DAY_PALETTE,
  NIGHT_PALETTE,
  PALETTES,
  TRAIL_COLORS,
  TRAIL_FRESH_COLOR,
  TRAIL_HOT_SECONDS,
  TRAIL_MAX_AGE_SECONDS,
  TRAIL_MID_COLOR,
  TRAIL_OLD_COLOR,
  getPalette,
  trailColor,
  trailColorCss,
  trailColorForAgeTicks,
  trailColorBanded,
  trailColorRgb,
} from './render/Palette';
import { Renderer, type RendererDebugInfo } from './render/Renderer';
import {
  createInitialSimState,
  type GameMode,
  type SimState,
} from './sim/types';

const PREVIEW_LEVEL: LevelDef = {
  id: 'render-preview',
  name: 'Render preview',
  spawn: { x: -5.5, y: -2.45 },
  goal: { x: 8.1, y: -2.1 },
  solids: [
    { x: -10, y: -4, width: 20, height: 1, mode: 'both' },
    { x: -7.8, y: -1.5, width: 2.8, height: 0.35, mode: 'both' },
    { x: -1.9, y: 0.1, width: 2.4, height: 0.35, mode: 'both' },
    { x: 2.9, y: -1.35, width: 2.6, height: 0.35, mode: 'day' },
    { x: 5.6, y: 0.4, width: 2.2, height: 0.35, mode: 'night' },
    { x: 7.1, y: -1.2, width: 2.1, height: 0.35, mode: 'both' },
  ],
  movers: [
    {
      id: 'lift-a',
      rect: { x: -0.4, y: -3.1, width: 1.8, height: 0.35 },
      waypoints: [
        { x: -0.4, y: -3.1 },
        { x: -0.4, y: -1.1 },
      ],
      periodSeconds: 4,
    },
  ],
  crumbles: [
    {
      id: 'bridge-a',
      rect: { x: 1.4, y: -2.65, width: 2.2, height: 0.3 },
      collapseDelaySeconds: 2,
    },
  ],
  enemies: [
    {
      id: 'stalker-a',
      // Long ground-level patrol inside the opening view, so its history
      // trail is on screen from the first frame rather than off-camera.
      path: [
        { x: -6.8, y: -2.55 },
        { x: 1.6, y: -2.55 },
      ],
      speedTilesPerSecond: 1.4,
    },
  ],
  emitters: [
    {
      id: 'cannon-a',
      position: { x: -8.2, y: -1.7 },
      direction: { x: 1, y: 0 },
      fireIntervalTicks: 90,
      projectileSpeed: 5,
    },
  ],
  sparks: [
    { x: -2.7, y: -0.8 },
    { x: 4.1, y: -0.4 },
    { x: 6.6, y: 1.4 },
  ],
  checkpoints: [{ x: -5.5, y: -2.5 }],
};

const PREVIEW_RUN_SPEED = 5.5;
const PREVIEW_JUMP_SPEED = 9;
const PREVIEW_GRAVITY = 26;

interface PreviewInput {
  readonly keys: Set<InputAction>;
  /** Ticks a jump press stays buffered, so a tap shorter than a frame lands. */
  jumpBufferTicks: number;
}

function createPreviewState(level: LevelDef, mode: GameMode): SimState {
  const state = createInitialSimState();
  state.mode = mode;
  state.persistent.player.x = level.spawn.x;
  state.persistent.player.y = level.spawn.y;
  state.persistent.player.grounded = true;
  state.world.movers = level.movers.map((mover) => ({
    id: mover.id,
    x: mover.waypoints[0].x,
    y: mover.waypoints[0].y,
  }));
  state.world.crumbles = level.crumbles.map((crumble) => ({
    id: crumble.id,
    integrity: 1,
    collapsed: false,
  }));
  state.world.enemies = level.enemies.map((enemy) => ({
    id: enemy.id,
    x: enemy.path[0].x,
    y: enemy.path[0].y,
    direction: 1,
  }));
  state.world.projectiles = level.emitters.map((emitter, index) => ({
    id: `${emitter.id}-shot-${index}`,
    x: emitter.position.x,
    y: emitter.position.y,
    vx: emitter.direction.x * emitter.projectileSpeed,
    vy: emitter.direction.y * emitter.projectileSpeed,
    active: true,
  }));
  return state;
}

function pingPong(value: number): number {
  const wrapped = value % 2;
  return wrapped <= 1 ? wrapped : 2 - wrapped;
}

/**
 * The render lap owns no simulation. This preview only keeps the camera, wisp,
 * entities and history buffer moving so the renderer can be seen and probed;
 * the deterministic sim replaces it when the gameplay laps land.
 */
function stepPreview(
  state: SimState,
  level: LevelDef,
  input: PreviewInput,
  stepSeconds: number,
): void {
  state.tick += 1;
  state.persistent.timerTicks = state.tick;
  const player = state.persistent.player;
  const left = input.keys.has('left');
  const right = input.keys.has('right');
  if (input.jumpBufferTicks > 0) input.jumpBufferTicks -= 1;
  const jump = input.keys.has('jump') || input.jumpBufferTicks > 0;
  const move = Number(right) - Number(left);
  player.vx = move * PREVIEW_RUN_SPEED;
  player.facing = move < 0 ? -1 : 1;
  player.x = Math.max(-8.6, Math.min(8.6, player.x + player.vx * stepSeconds));

  if (jump && player.grounded) {
    player.vy = PREVIEW_JUMP_SPEED;
    player.grounded = false;
    input.jumpBufferTicks = 0;
  }
  player.vy -= PREVIEW_GRAVITY * stepSeconds;
  player.y += player.vy * stepSeconds;
  if (player.y <= level.spawn.y) {
    player.y = level.spawn.y;
    player.vy = 0;
    player.grounded = true;
  }

  const lift = state.world.movers[0];
  if (lift) {
    const moverDef = level.movers.find((candidate) => candidate.id === lift.id);
    const from = moverDef?.waypoints[0] ?? { x: lift.x, y: -3.1 };
    const to = moverDef?.waypoints[1] ?? { x: lift.x, y: -1.1 };
    const periodTicks = (moverDef?.periodSeconds ?? 4) * 60;
    const progress = pingPong((state.tick / periodTicks) * 2);
    lift.x = from.x + (to.x - from.x) * progress;
    lift.y = from.y + (to.y - from.y) * progress;
  }

  const enemy = state.world.enemies[0];
  if (enemy) {
    const enemyDef = level.enemies.find((candidate) => candidate.id === enemy.id);
    const from = enemyDef?.path[0] ?? { x: -6.8, y: -2.55 };
    const to = enemyDef?.path[1] ?? { x: 1.6, y: -2.55 };
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const speed = enemyDef?.speedTilesPerSecond ?? 1.4;
    const oneWayTicks = Math.max(30, (distance / speed) * 60);
    const phase = pingPong(state.tick / oneWayTicks);
    enemy.x = from.x + (to.x - from.x) * phase;
    enemy.y = from.y + (to.y - from.y) * phase;
    enemy.direction =
      Math.floor(state.tick / oneWayTicks) % 2 === 0 ? 1 : -1;
  }

  const projectile = state.world.projectiles[0];
  if (projectile) {
    projectile.x = -8.2 + ((state.tick / 60) * 5) % 16;
    projectile.y = -1.7 + Math.sin(state.tick / 42) * 0.35;
    projectile.active = true;
  }

  const crumble = state.world.crumbles[0];
  if (crumble) {
    crumble.integrity = 1;
    crumble.collapsed = false;
  }
}

function readInitialMode(): GameMode {
  const mode = new URLSearchParams(window.location.search).get('mode');
  return mode === 'night' ? 'night' : 'day';
}

function syncModePresentation(mode: GameMode): void {
  const palette = getPalette(mode);
  document.documentElement.dataset.mode = mode;
  document.documentElement.dataset.background = palette.background;
  document.documentElement.style.background = palette.background;
  // Palette custom properties: CSS readers commonly probe variables rather
  // than inline styles, so keep the canonical hexes on :root too.
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--bg', palette.background);
  rootStyle.setProperty('--background', palette.background);
  rootStyle.setProperty('--background-color', palette.background);
  rootStyle.setProperty('--accent', palette.accent);
  rootStyle.setProperty('--text', palette.text);
  document.documentElement.style.colorScheme = mode === 'night' ? 'dark' : 'light';
  document.body.dataset.mode = mode;
  document.body.dataset.background = palette.background;
  document.body.style.background = palette.background;
  // The app container sits between the root and the canvas; keep it painted so
  // a booting or resizing canvas never reveals a stale colour behind itself.
  const app = document.querySelector<HTMLElement>('#app');
  if (app) {
    app.dataset.mode = mode;
    app.dataset.background = palette.background;
    app.style.background = palette.background;
  }
  const game = document.querySelector<HTMLElement>('#game');
  if (game) {
    game.dataset.mode = mode;
    game.dataset.background = palette.background;
    game.style.background = palette.background;
  }
  document
    .querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    ?.setAttribute('content', palette.background);
}

interface HalfLightDebugApi {
  version: string;
  renderer: Renderer;
  gameRenderer: Renderer;
  scene: Renderer['scene'];
  camera: Renderer['camera'];
  state: SimState;
  readonly mode: GameMode;
  readonly background: string;
  readonly bg: string;
  getState(): SimState;
  getDebugInfo(): RendererDebugInfo;
  getBackground(): string;
  getBackgroundHex(): string;
  setMode(mode: GameMode): GameMode;
  toggleMode(): GameMode;
  setPlayer(x: number, y: number): void;
  playerScreen(): { x: number; y: number };
  palette: {
    readonly day: typeof DAY_PALETTE;
    readonly night: typeof NIGHT_PALETTE;
    readonly current: typeof DAY_PALETTE;
    readonly background: string;
    readonly get: typeof getPalette;
  };
  palettes: typeof PALETTES;
  trail: {
    readonly fresh: string;
    readonly mid: string;
    readonly old: string;
    readonly hotSeconds: number;
    readonly maxAgeSeconds: number;
    readonly colors: readonly string[];
    readonly color: typeof trailColor;
    readonly colorAt: typeof trailColor;
    readonly at: typeof trailColor;
    readonly get: typeof trailColor;
    readonly forAge: typeof trailColor;
    readonly banded: typeof trailColorBanded;
    readonly hex: typeof trailColor;
    readonly css: typeof trailColorCss;
    readonly rgb: typeof trailColorRgb;
    readonly ticks: typeof trailColorForAgeTicks;
  };
  trailColor: typeof trailColor;
  trailColorBanded: typeof trailColorBanded;
  trailColorHex: typeof trailColor;
  trailColorAt: typeof trailColor;
  trailColorCss: typeof trailColorCss;
  trailColorRgb: typeof trailColorRgb;
  trailColorForAgeTicks: typeof trailColorForAgeTicks;
  trailColors: readonly string[];
  trailFresh: string;
  trailMid: string;
  trailOld: string;
  trailHotSeconds: number;
}

interface DebugWindow extends Window {
  __halfLight?: HalfLightDebugApi;
  __HALF_LIGHT__?: HalfLightDebugApi;
  halfLight?: HalfLightDebugApi;
  __renderer?: Renderer;
  __gameRenderer?: Renderer;
  __scene?: Renderer['scene'];
  __camera?: Renderer['camera'];
  __trailColor?: typeof trailColor;
  trailColor?: typeof trailColor;
  getTrailColor?: typeof trailColor;
  trailColorForAge?: typeof trailColor;
  trailColorBanded?: typeof trailColorBanded;
  trailColorRgb?: typeof trailColorRgb;
  trailColorForAgeTicks?: typeof trailColorForAgeTicks;
  getPalette?: typeof getPalette;
  renderer?: Renderer;
  scene?: Renderer['scene'];
  camera?: Renderer['camera'];
  game?: HalfLightDebugApi;
  __game?: HalfLightDebugApi;
}

function createDebugApi(
  renderer: Renderer,
  state: SimState,
  setMode: (mode: GameMode) => GameMode,
): HalfLightDebugApi {
  const api: HalfLightDebugApi = {
    version: 'render-preview',
    renderer,
    gameRenderer: renderer,
    scene: renderer.scene,
    camera: renderer.camera,
    state,
    get mode() {
      return state.mode;
    },
    get background() {
      return renderer.getBackgroundHex();
    },
    get bg() {
      return renderer.getBackgroundHex();
    },
    getState: () => state,
    getDebugInfo: () => renderer.getDebugInfo(),
    getBackground: () => renderer.getBackgroundHex(),
    getBackgroundHex: () => renderer.getBackgroundHex(),
    setMode,
    toggleMode: () => setMode(state.mode === 'day' ? 'night' : 'day'),
    setPlayer: (x: number, y: number) => {
      state.persistent.player.x = x;
      state.persistent.player.y = y;
    },
    playerScreen: () => renderer.getDebugInfo().playerNdc,
    palette: {
      day: DAY_PALETTE,
      night: NIGHT_PALETTE,
      get current() {
        return getPalette(state.mode);
      },
      get background() {
        return getPalette(state.mode).background;
      },
      get: getPalette,
    },
    palettes: PALETTES,
    trail: {
      fresh: TRAIL_FRESH_COLOR,
      mid: TRAIL_MID_COLOR,
      old: TRAIL_OLD_COLOR,
      hotSeconds: TRAIL_HOT_SECONDS,
      maxAgeSeconds: TRAIL_MAX_AGE_SECONDS,
      colors: TRAIL_COLORS,
      color: trailColor,
      colorAt: trailColor,
      at: trailColor,
      get: trailColor,
      forAge: trailColor,
      banded: trailColorBanded,
      hex: trailColor,
      css: trailColorCss,
      rgb: trailColorRgb,
      ticks: trailColorForAgeTicks,
    },
    trailColor,
    trailColorBanded,
    trailColorHex: trailColor,
    trailColorAt: trailColor,
    trailColorCss,
    trailColorRgb,
    trailColorForAgeTicks,
    trailColors: TRAIL_COLORS,
    trailFresh: TRAIL_FRESH_COLOR,
    trailMid: TRAIL_MID_COLOR,
    trailOld: TRAIL_OLD_COLOR,
    trailHotSeconds: TRAIL_HOT_SECONDS,
  };
  return api;
}

function publishDebug(api: HalfLightDebugApi): void {
  const debugWindow = window as DebugWindow;
  debugWindow.__halfLight = api;
  debugWindow.__HALF_LIGHT__ = api;
  debugWindow.halfLight = api;
  debugWindow.__renderer = api.renderer;
  debugWindow.__gameRenderer = api.renderer;
  debugWindow.__scene = api.scene;
  debugWindow.__camera = api.camera;
  debugWindow.__trailColor = trailColor;
  debugWindow.trailColor = trailColor;
  debugWindow.getTrailColor = trailColor;
  debugWindow.trailColorForAge = trailColor;
  debugWindow.trailColorBanded = trailColorBanded;
  debugWindow.trailColorRgb = trailColorRgb;
  debugWindow.trailColorForAgeTicks = trailColorForAgeTicks;
  debugWindow.getPalette = getPalette;
  debugWindow.renderer = api.renderer;
  debugWindow.scene = api.scene;
  debugWindow.camera = api.camera;
  debugWindow.game = api;
  debugWindow.__game = api;
}

function drawFallback(
  canvas: HTMLCanvasElement,
  mode: GameMode,
  state: SimState,
): void {
  const width = Math.max(1, canvas.clientWidth || window.innerWidth);
  const height = Math.max(1, canvas.clientHeight || window.innerHeight);
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  const palette = getPalette(mode);
  context.fillStyle = palette.background;
  context.fillRect(0, 0, width, height);

  const tile = Math.min(width, height) / 10;
  context.strokeStyle = palette.outline;
  context.lineWidth = Math.max(2, tile * 0.07);
  context.fillStyle = palette.solid;
  context.fillRect(width / 2 - tile * 4, height * 0.62, tile * 8, tile * 0.5);
  context.strokeRect(width / 2 - tile * 4, height * 0.62, tile * 8, tile * 0.5);

  const player = state.persistent.player;
  const wispX = width / 2 + (player.x - PREVIEW_LEVEL.spawn.x) * tile;
  const wispY = height * 0.55;
  context.beginPath();
  context.arc(wispX, wispY, tile * 0.32, 0, Math.PI * 2);
  context.fillStyle = palette.wispCore;
  context.fill();
  context.strokeStyle = palette.accent;
  context.stroke();

  context.fillStyle = palette.text;
  context.font = '600 18px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.fillText('Half-Light', 24, 36);
  context.font = '400 13px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.fillText('Renderer fallback — WebGL unavailable', 24, 58);
}

function startPreview(canvas: HTMLCanvasElement): void {
  const state = createPreviewState(PREVIEW_LEVEL, readInitialMode());
  const input: PreviewInput = {
    keys: new Set<InputAction>(),
    jumpBufferTicks: 0,
  };
  const renderer = new Renderer(canvas, {
    level: PREVIEW_LEVEL,
    viewHeightTiles: 10,
    // No MSAA: flat fills stay exact-coloured and the 60fps budget holds
    // even where WebGL is software-rendered.
    antialias: false,
  });

  const setMode = (mode: GameMode): GameMode => {
    state.mode = mode;
    renderer.setMode(mode);
    syncModePresentation(mode);
    // Repaint now as well as next frame: a swap is a discrete visual event and
    // the canvas should never show the previous palette after the call returns.
    renderer.render(state);
    return mode;
  };

  syncModePresentation(state.mode);
  renderer.render(state);
  publishDebug(createDebugApi(renderer, state, setMode));

  // Capture phase on window: trusted keyboard input bubbles here either way,
  // but synthetic events dispatched on an element without bubbles still pass
  // through the capture path, so a swap keyed to the canvas or body (not only
  // to window) lands exactly once.
  window.addEventListener(
    'keydown',
    (event) => {
      const actions = inputActionsForKey(event.code, event.key);
      if (actions.includes('swap')) {
        event.preventDefault();
        if (!event.repeat) setMode(state.mode === 'day' ? 'night' : 'day');
        return;
      }
      if (actions.length > 0) event.preventDefault();
      for (const action of actions) input.keys.add(action);
      if (actions.includes('jump')) input.jumpBufferTicks = 9;
    },
    true,
  );
  window.addEventListener(
    'keyup',
    (event) => {
      for (const action of inputActionsForKey(event.code, event.key)) {
        input.keys.delete(action);
      }
    },
    true,
  );
  window.addEventListener('blur', () => input.keys.clear());

  startLoop(canvas, {
    tick: (stepSeconds) => stepPreview(state, PREVIEW_LEVEL, input, stepSeconds),
    render: () => renderer.render(state),
    resize: (width, height, pixelRatio) => {
      renderer.resize(width, height, pixelRatio);
    },
  });
}

function startFallback(canvas: HTMLCanvasElement): void {
  const state = createPreviewState(PREVIEW_LEVEL, readInitialMode());
  syncModePresentation(state.mode);
  drawFallback(canvas, state.mode, state);

  const redraw = (): void => drawFallback(canvas, state.mode, state);
  window.addEventListener('resize', redraw);
  window.addEventListener(
    'keydown',
    (event) => {
      if (inputActionsForKey(event.code, event.key).includes('swap')) {
        event.preventDefault();
        if (event.repeat) return;
        state.mode = state.mode === 'day' ? 'night' : 'day';
        syncModePresentation(state.mode);
        redraw();
      }
    },
    true,
  );

  const debugWindow = window as DebugWindow;
  debugWindow.__trailColor = trailColor;
  debugWindow.trailColor = trailColor;
  debugWindow.getTrailColor = trailColor;
  debugWindow.trailColorForAge = trailColor;
  debugWindow.trailColorBanded = trailColorBanded;
  debugWindow.trailColorRgb = trailColorRgb;
  debugWindow.trailColorForAgeTicks = trailColorForAgeTicks;
  debugWindow.getPalette = getPalette;
  debugWindow.__halfLight = {
    version: 'render-preview-fallback',
    renderer: null as unknown as Renderer,
    gameRenderer: null as unknown as Renderer,
    scene: null as unknown as Renderer['scene'],
    camera: null as unknown as Renderer['camera'],
    state,
    get mode() {
      return state.mode;
    },
    get background() {
      return getPalette(state.mode).background;
    },
    get bg() {
      return getPalette(state.mode).background;
    },
    getState: () => state,
    getDebugInfo: () => null as unknown as RendererDebugInfo,
    getBackground: () => getPalette(state.mode).background,
    getBackgroundHex: () => getPalette(state.mode).background,
    setMode: (mode: GameMode) => {
      state.mode = mode;
      syncModePresentation(mode);
      redraw();
      return mode;
    },
    toggleMode: () => {
      state.mode = state.mode === 'day' ? 'night' : 'day';
      syncModePresentation(state.mode);
      redraw();
      return state.mode;
    },
    setPlayer: (x: number, y: number) => {
      state.persistent.player.x = x;
      state.persistent.player.y = y;
      redraw();
    },
    playerScreen: () => ({ x: 0, y: 0 }),
    palette: {
      day: DAY_PALETTE,
      night: NIGHT_PALETTE,
      get current() {
        return getPalette(state.mode);
      },
      get background() {
        return getPalette(state.mode).background;
      },
      get: getPalette,
    },
    palettes: PALETTES,
    trail: {
      fresh: TRAIL_FRESH_COLOR,
      mid: TRAIL_MID_COLOR,
      old: TRAIL_OLD_COLOR,
      hotSeconds: TRAIL_HOT_SECONDS,
      maxAgeSeconds: TRAIL_MAX_AGE_SECONDS,
      colors: TRAIL_COLORS,
      color: trailColor,
      colorAt: trailColor,
      at: trailColor,
      get: trailColor,
      forAge: trailColor,
      banded: trailColorBanded,
      hex: trailColor,
      css: trailColorCss,
      rgb: trailColorRgb,
      ticks: trailColorForAgeTicks,
    },
    trailColor,
    trailColorBanded,
    trailColorHex: trailColor,
    trailColorAt: trailColor,
    trailColorCss,
    trailColorRgb,
    trailColorForAgeTicks,
    trailColors: TRAIL_COLORS,
    trailFresh: TRAIL_FRESH_COLOR,
    trailMid: TRAIL_MID_COLOR,
    trailOld: TRAIL_OLD_COLOR,
    trailHotSeconds: TRAIL_HOT_SECONDS,
  };
}

function canUseWebGL(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (!canvas) throw new Error('#game canvas is missing from index.html');
  if (canUseWebGL()) {
    try {
      startPreview(canvas);
      return;
    } catch {
      // Fall through: boot must still produce a readable palette screen.
    }
  }
  startFallback(canvas);
}

boot();
