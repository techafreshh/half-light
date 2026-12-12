import { AudioEngine, createWebAudioContext } from './audio/AudioEngine';
import { isDoorOpen, openDoor } from './entities/Door';
import { applySparkMask, sparkMask } from './entities/Spark';
import { Game, assistTimeScale, type GameState } from './game/Game';
import { GhostPlayer, type GhostFrame } from './ghost/GhostPlayer';
import { GhostRecorder } from './ghost/GhostRecorder';
import { startLoop } from './game/Loop';
import {
  createKeyboard,
  type Keyboard,
  type KeyboardSample,
} from './input/Keyboard';
import { IDLE_INPUT_FRAME, type InputFrame } from './input/InputFrame';
import { LEVEL_REGISTRY, getLevelEntry } from './levels/index';
import type { LevelDef, Vec2 } from './levels/types';
import {
  DAY_PALETTE,
  NIGHT_PALETTE,
  PALETTES,
  TRAIL_COLORS,
  TRAIL_FRESH_COLOR,
  TRAIL_HOT_SECONDS,
  TRAIL_HOT_TICKS,
  TRAIL_MAX_AGE_SECONDS,
  TRAIL_MAX_AGE_TICKS,
  TRAIL_MID_COLOR,
  TRAIL_OLD_COLOR,
  getPalette,
  trailAgeSeconds,
  trailAgeTicks,
  trailColor,
  trailColorBanded,
  trailColorCss,
  trailColorForAgeTicks,
  trailColorRgb,
} from './render/Palette';
import { Renderer, type RendererDebugInfo } from './render/Renderer';
import type { PostFx, PostFxDebugState } from './render/PostFx';
import { FALL_OUT_DEPTH, Sim } from './sim/Sim';
import type { SimEvent } from './sim/events';
import {
  createInitialSimState,
  type ChaserState,
  type GameMode,
  type SimState,
} from './sim/types';
import {
  SaveStore,
  type BestState,
  type GhostData,
  type ProgressState,
  type SaveData,
  type SettingsPatch,
  type SettingsState,
} from './storage/SaveStore';
import {
  CompleteCard,
  DEFAULT_COMPLETE_NARRATIVE,
  narrativeAfterForLevel,
  type CompleteCardView,
} from './ui/CompleteCard';
import { Epilogue, type EpilogueTotals } from './ui/Epilogue';
import { Hud, type HudState } from './ui/Hud';
import { LevelGrid, type LevelGridTile } from './ui/LevelGrid';
import { Pause, type PauseState } from './ui/Pause';
import { Title, type TitleAction } from './ui/Title';

interface LevelSlot {
  id: string;
  name: string;
}

/**
 * Shell-only level slots derived from the ordered registry. Ids and names are
 * canonical there; the grid and progress saves keep this { id, name } shape.
 */
const LEVEL_SLOTS: readonly LevelSlot[] = LEVEL_REGISTRY.map(
  ({ id, name }) => ({ id, name }),
);

/**
 * The render lap owns no simulation. This preview keeps the camera, wisp,
 * entities and history buffer moving until the deterministic sim lands, so
 * every renderer surface can be seen and probed from the running app.
 */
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

function stepPreview(
  state: SimState,
  level: LevelDef,
  frame: InputFrame,
  input: PreviewInput,
  stepSeconds: number,
): void {
  state.tick += 1;
  state.persistent.timerTicks = state.tick;
  const player = state.persistent.player;
  if (input.jumpBufferTicks > 0) input.jumpBufferTicks -= 1;
  const jump = frame.jumpHeld || input.jumpBufferTicks > 0;
  player.vx = frame.move * PREVIEW_RUN_SPEED;
  player.facing = frame.move < 0 ? -1 : 1;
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
  // The DOM shell reads the short names too; invert it with the canvas so the
  // title and HUD stay legible instead of sitting dark-on-dark in Night.
  rootStyle.setProperty('--cream', palette.background);
  rootStyle.setProperty('--ink', palette.text);
  rootStyle.setProperty('--coral', palette.accent);
  rootStyle.setProperty('--amber', palette.solidAlt);
  rootStyle.setProperty('--mint', TRAIL_FRESH_COLOR);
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

function drawFallback(
  canvas: HTMLCanvasElement,
  mode: GameMode,
  state: SimState,
  spawnX: number = PREVIEW_LEVEL.spawn.x,
  ghost?: { x: number; y: number; spawnY: number } | null,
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
  const wispX = width / 2 + (player.x - spawnX) * tile;
  const wispY = height * 0.55;
  context.beginPath();
  context.arc(wispX, wispY, tile * 0.32, 0, Math.PI * 2);
  context.fillStyle = palette.wispCore;
  context.fill();
  context.strokeStyle = palette.accent;
  context.stroke();

  // The 2D fallback still replays the PB ghost as a translucent wisp so the
  // replay is visible (and probeable) without WebGL.
  if (ghost) {
    const ghostX = width / 2 + (ghost.x - spawnX) * tile;
    const ghostY = height * 0.55 - (ghost.y - ghost.spawnY) * tile;
    context.globalAlpha = 0.35;
    context.beginPath();
    context.arc(ghostX, ghostY, tile * 0.32, 0, Math.PI * 2);
    context.fillStyle = palette.wispCore;
    context.fill();
    context.globalAlpha = 0.55;
    context.strokeStyle = palette.accent;
    context.stroke();
    context.globalAlpha = 1;
  }

  context.fillStyle = palette.text;
  context.font = '600 18px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.fillText('Half-Light', 24, 36);
  context.font = '400 13px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.fillText('Renderer fallback — WebGL unavailable', 24, 58);
}

interface HalfLightDebugApi {
  readonly game: Game;
  readonly keyboard: Keyboard;
  readonly title: Title;
  readonly hud: Hud;
  readonly levelGrid: LevelGrid;
  readonly pause: Pause;
  readonly completeCard: CompleteCard;
  readonly epilogue: Epilogue;
  readonly audio: AudioEngine;
  readonly audioEngine: AudioEngine;
  readonly levels: readonly LevelSlot[];
  readonly level: LevelDef;
  readonly progress: ProgressState;
  readonly settings: SettingsState;
  readonly save: SaveData;
  readonly gridTiles: readonly LevelGridTile[];
  readonly pauseState: PauseState;
  readonly completeCardView: CompleteCardView;
  readonly epilogueTotals: EpilogueTotals;
  renderGrid(): void;
  getProgress(): ProgressState;
  getSettings(): SettingsState;
  /** Persist a settings patch exactly as the UI does; read back via getSettings(). */
  saveSettings(patch: SettingsPatch): boolean;
  getSave(): SaveData;
  getBest(): BestState;
  getGridTiles(): readonly LevelGridTile[];
  getPauseState(): PauseState;
  getCompleteCard(): CompleteCardView;
  getEpilogueTotals(): EpilogueTotals;
  readonly ghost: GhostPlayer;
  readonly ghostPlayer: GhostPlayer;
  readonly ghostRecorder: GhostRecorder | null;
  readonly ghostData: GhostData | null;
  readonly ghostFrame: GhostFrame | null;
  readonly ghostFrames: readonly number[];
  readonly ghostIndex: number;
  readonly ghostEnabled: boolean;
  setGhost(enabled: boolean): boolean;
  toggleGhost(): boolean;
  getGhost(): GhostData | null;
  getGhostFrames(): readonly number[];
  getGhostFrame(): GhostFrame | null;
  getGhostIndex(): number;
  getGhostRecorder(): GhostRecorder | null;
  loadGhost(levelId?: string): GhostData | null;
  saveGhost(timeMs?: number): boolean;
  setAssist(enabled: boolean): boolean;
  toggleAssist(): boolean;
  /** Live Assist state and the wall-clock scale the loop is applying. */
  readonly assist: boolean;
  readonly assistEnabled: boolean;
  readonly timeScale: number;
  readonly speedScale: number;
  getAssist(): boolean;
  getTimeScale(): number;
  /** Effective checkpoints, including the Assist point while it is enabled. */
  readonly checkpoints: readonly Vec2[];
  readonly assistCheckpoint: Vec2 | null;
  readonly extraCheckpoint: Vec2 | null;
  readonly effectiveLevel: LevelDef;
  showEpilogue(): void;
  /** Authored simulation currently on screen; null on shell/preview screens. */
  readonly sim: Sim | null;
  readonly activeSim: Sim | null;
  /** The sim's 360-tick history ring; null on shell/preview screens. */
  readonly rewindBuffer: Sim['rewindBuffer'] | null;
  readonly buffer: Sim['rewindBuffer'] | null;
  /** The finale's un-rewindable pursuer; null on every other level/screen. */
  readonly chaser: ChaserState | null;
  getChaser(): ChaserState | null;
  chaserX(): number | null;
  /** Events emitted by the most recent tick/step, for DOM-only probes. */
  readonly lastEvents: readonly SimEvent[];
  /** Ticks behind the write head for `tick` (oldest retained frame by default). */
  ageOf(tick?: number): number;
  readonly state: GameState | SimState;
  readonly simState: SimState;
  readonly renderState: SimState;
  readonly tick: number;
  readonly lastFrame: InputFrame;
  readonly inputFrame: InputFrame;
  readonly frame: InputFrame;
  readonly lastInputFrame: InputFrame;
  readonly history: readonly InputFrame[];
  readonly renderer: Renderer | null;
  readonly gameRenderer: Renderer | null;
  readonly scene: Renderer['scene'] | null;
  readonly camera: Renderer['camera'] | null;
  readonly background: string;
  readonly bg: string;
  readonly postFx: PostFx | null;
  readonly postFX: PostFx | null;
  readonly fx: PostFx | null;
  readonly postFxEnabled: boolean;
  readonly postFxAutoDisabled: boolean;
  press(key: string): this;
  release(key: string): this;
  sample(): KeyboardSample;
  startLevel(index: number): void;
  /** Advance the authored sim one tick synchronously (verification aid). */
  tickSim(frame?: Partial<InputFrame>): SimEvent[] | null;
  /** Advance the authored sim N ticks synchronously (verification aid). */
  stepSim(ticks?: number, frame?: Partial<InputFrame>): SimEvent[] | null;
  getState(): SimState;
  getGameState(): GameState;
  /** 0-based level the shell is on; Next advances it. */
  readonly levelIndex: number;
  getLevelIndex(): number;
  getHudState(): HudState;
  getHud(): Hud;
  /**
   * Grant one spark: an explicit index targets that spark; no argument (or a
   * negative index) grants the lowest uncollected one.
   */
  collectSpark(index?: number): boolean;
  activateCheckpoint(index?: number): boolean;
  die(): boolean;
  kill(): boolean;
  respawn(): void;
  openDoor(): boolean;
  isDoorOpen(): boolean;
  getRespawn(): { x: number; y: number };
  getSparkMask(): number;
  getKillPlane(): number;
  getDebugInfo(): RendererDebugInfo | null;
  getBackground(): string;
  getBackgroundHex(): string;
  setMode(mode: GameMode): GameMode;
  toggleMode(): GameMode;
  getPostFx(): PostFx | null;
  getPostFxState(): PostFxDebugState | null;
  setPostFx(enabled: boolean): boolean;
  togglePostFx(): boolean;
  forceFps(fps: number, seconds?: number): boolean;
  debugForceFps(fps: number, seconds?: number): boolean;
  simulateLowFps(fps: number, seconds?: number): boolean;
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
    readonly hotTicks: number;
    readonly maxAgeSeconds: number;
    readonly maxAgeTicks: number;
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
    readonly ageTicks: typeof trailAgeTicks;
    readonly ageSeconds: typeof trailAgeSeconds;
  };
  trailColor: typeof trailColor;
  trailColorBanded: typeof trailColorBanded;
  trailColorHex: typeof trailColor;
  trailColorAt: typeof trailColor;
  trailColorCss: typeof trailColorCss;
  trailColorRgb: typeof trailColorRgb;
  trailColorForAgeTicks: typeof trailColorForAgeTicks;
  trailAgeTicks: typeof trailAgeTicks;
  trailAgeSeconds: typeof trailAgeSeconds;
  trailColors: readonly string[];
  trailFresh: string;
  trailMid: string;
  trailOld: string;
  trailHotSeconds: number;
  trailHotTicks: number;
  trailMaxAgeTicks: number;
}

interface DebugWindow extends Window {
  __halfLight?: HalfLightDebugApi;
  __HALF_LIGHT__?: HalfLightDebugApi;
  halfLight?: HalfLightDebugApi;
  __gameRenderer?: Renderer | null;
  __renderer?: Renderer | null;
  __scene?: Renderer['scene'] | null;
  __camera?: Renderer['camera'] | null;
  __trailColor?: typeof trailColor;
  trailColor?: typeof trailColor;
  getTrailColor?: typeof trailColor;
  trailColorForAge?: typeof trailColor;
  trailColorBanded?: typeof trailColorBanded;
  trailColorRgb?: typeof trailColorRgb;
  trailColorForAgeTicks?: typeof trailColorForAgeTicks;
  getPalette?: typeof getPalette;
  postFx?: PostFx | null;
  __postFx?: PostFx | null;
  halfLightPostFx?: PostFx | null;
  setPostFx?: (enabled: boolean) => boolean;
  togglePostFx?: () => boolean;
  renderer?: Renderer | null;
  scene?: Renderer['scene'] | null;
  camera?: Renderer['camera'] | null;
  game?: unknown;
  halfLightGame?: unknown;
}

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const app = document.querySelector<HTMLElement>('#app');
  const gridElement = document.querySelector<HTMLElement>('#level-grid');
  if (!canvas || !app || !gridElement) {
    throw new Error('The game shell markup is missing from index.html');
  }

  const screens = Array.from(
    document.querySelectorAll<HTMLElement>('[data-screen]'),
  );
  const hud = new Hud();
  const levelGrid = new LevelGrid({ root: gridElement });
  const pause = new Pause();
  const completeCard = new CompleteCard();
  const epilogue = new Epilogue();
  const saveStore = new SaveStore();
  const audio = new AudioEngine({
    context: createWebAudioContext(),
    storage: saveStore,
  });
  let progress = saveStore.loadProgress();
  let settings = saveStore.loadSettings();
  // A run that ever enabled Assist stays flagged even if it is turned back
  // off before the door, so its PB cannot look like an unassisted run.
  let assistUsed = false;
  let postFxFallbackEnabled = settings.postFx;
  let tickCount = 0;
  let lastFrame: InputFrame = { ...IDLE_INPUT_FRAME };
  let lastSimEvents: SimEvent[] = [];
  const history: InputFrame[] = [];
  const previewInput: PreviewInput = { jumpBufferTicks: 0 };

  let simState = createPreviewState(PREVIEW_LEVEL, readInitialMode());
  // A real authored level runs through Sim; shell slots keep the preview.
  let activeSim: Sim | null = null;
  let activeDef: LevelDef | null = null;
  let activeLevelIndex: number | null = null;
  const ghostPlayer = new GhostPlayer();
  let ghostRecorder: GhostRecorder | null = null;
  let activeGhost: GhostData | null = null;
  const currentSimState = (): SimState => activeSim?.state ?? simState;
  const hintElement = document.querySelector<HTMLElement>('#level-hint');
  const setHint = (text: string): void => {
    if (hintElement) hintElement.textContent = text;
  };
  let renderer: Renderer | null = null;
  try {
    renderer = new Renderer(canvas, {
      level: PREVIEW_LEVEL,
      viewHeightTiles: 10,
      // No MSAA: flat fills stay exact-coloured and the 60fps budget holds
      // even where WebGL is software-rendered.
      antialias: false,
      postFx: settings.postFx,
      ghostPlayer,
    });
    if (simState.mode !== 'day') renderer.setMode(simState.mode);
    renderer.render(simState);
  } catch {
    renderer = null;
  }

  const background = (): string =>
    renderer?.getBackgroundHex() ??
    getPalette(currentSimState().mode).background;

  const drawFrame = (alpha = 0, deltaSeconds?: number): void => {
    const state = currentSimState();
    if (renderer) renderer.render(state, alpha, deltaSeconds);
    else
      drawFallback(
        canvas,
        state.mode,
        state,
        (activeDef ?? PREVIEW_LEVEL).spawn.x,
        ghostPlayer.visible
          ? {
              x: ghostPlayer.x,
              y: ghostPlayer.y,
              spawnY: (activeDef ?? PREVIEW_LEVEL).spawn.y,
            }
          : null,
      );
  };

  function currentPostFxEnabled(): boolean {
    return renderer?.postFx.isEnabled() ?? postFxFallbackEnabled;
  }

  function syncPostFxUi(): void {
    const fx = renderer?.postFx ?? null;
    const enabled = fx ? fx.isEnabled() : postFxFallbackEnabled;
    const autoDisabled = fx?.isAutoDisabled() ?? false;
    const label = `Post FX: ${enabled ? 'On' : 'Off'}`;
    for (const button of document.querySelectorAll<HTMLElement>(
      '[data-postfx-toggle]',
    )) {
      button.textContent = label;
      button.dataset.postfxState = enabled
        ? autoDisabled
          ? 'auto-off'
          : 'on'
        : 'off';
      button.dataset.postfxAuto = String(autoDisabled);
      button.setAttribute('aria-pressed', String(enabled));
      button.setAttribute(
        'aria-label',
        enabled ? 'Disable Post FX' : 'Enable Post FX',
      );
    }
    app?.setAttribute('data-postfx', enabled ? 'on' : 'off');
    app?.setAttribute('data-postfx-auto', String(autoDisabled));
    document.documentElement.dataset.postfx = enabled ? 'on' : 'off';
    document.body.dataset.postfx = enabled ? 'on' : 'off';
    if (canvas) {
      canvas.dataset.postfx = enabled ? 'on' : 'off';
      canvas.dataset.postfxAuto = String(autoDisabled);
      canvas.dataset.postfxAvailable = String(fx?.isAvailable() ?? false);
    }
    syncPauseUi();
  }

  function syncPauseUi(): PauseState {
    const state = pause.update({
      ghost: settings.ghost,
      assist: settings.assist,
      postFx: currentPostFxEnabled(),
    });
    ghostPlayer.setEnabled(state.ghost);
    app?.setAttribute('data-ghost', String(state.ghost));
    app?.setAttribute('data-assist', String(state.assist));
    return state;
  }

  function setGhostEnabled(enabled: boolean): boolean {
    settings = { ...settings, ghost: Boolean(enabled) };
    saveStore.saveSettings({ ghost: settings.ghost });
    syncPauseUi();
    return settings.ghost;
  }

  function toggleGhostEnabled(): boolean {
    return setGhostEnabled(!settings.ghost);
  }

  function setAssistEnabled(enabled: boolean): boolean {
    settings = { ...settings, assist: Boolean(enabled) };
    saveStore.saveSettings({ assist: settings.assist });
    // A mid-run toggle is immediate: the live sim deepens/trims its ring and
    // enables/removes the extra checkpoint, while the loop reads the new wall
    // scale on its next frame.
    activeSim?.setAssist(settings.assist);
    ghostRecorder?.setAssist(settings.assist);
    if (settings.assist && activeSim) assistUsed = true;
    game.setAssist(settings.assist);
    renderer?.setAssistCheckpoint(activeSim?.assistCheckpoint ?? null);
    syncPauseUi();
    renderGrid();
    if (renderer) drawFrame();
    return settings.assist;
  }

  function toggleAssistEnabled(): boolean {
    return setAssistEnabled(!settings.assist);
  }

  function setPostFxEnabled(enabled: boolean): boolean {
    const fx = renderer?.postFx ?? null;
    if (fx) {
      fx.setEnabled(enabled);
      postFxFallbackEnabled = fx.isEnabled();
    } else {
      postFxFallbackEnabled = Boolean(enabled);
    }
    settings = { ...settings, postFx: postFxFallbackEnabled };
    saveStore.saveSettings({ postFx: postFxFallbackEnabled });
    syncPostFxUi();
    if (renderer) drawFrame();
    return postFxFallbackEnabled;
  }

  function togglePostFxEnabled(): boolean {
    return setPostFxEnabled(!currentPostFxEnabled());
  }

  const setMode = (mode: GameMode): GameMode => {
    simState.mode = mode;
    activeSim?.setMode(mode);
    renderer?.setMode(mode);
    syncModePresentation(mode);
    drawFrame();
    return mode;
  };

  const resetPreview = (mode: GameMode = simState.mode): void => {
    simState = createPreviewState(PREVIEW_LEVEL, mode);
    previewInput.jumpBufferTicks = 0;
    renderer?.setLevel(PREVIEW_LEVEL);
    renderer?.setMode(mode);
    syncModePresentation(mode);
    drawFrame();
  };

  syncModePresentation(simState.mode);

  if (renderer && !renderer.postFx.isAvailable()) {
    // The composer could not be built on this context: keep the flat renderer
    // and make the stored setting agree with what is actually on screen.
    postFxFallbackEnabled = false;
    settings = { ...settings, postFx: false };
    saveStore.saveSettings({ postFx: false });
  }
  renderer?.postFx.subscribe((change) => {
    if (change.reason !== 'auto' && change.reason !== 'fallback') return;
    // Auto-degrade and composer failure both land as a stored opt-out. The
    // current frame already paints flat, so do not re-enter the renderer here.
    postFxFallbackEnabled = change.enabled;
    settings = { ...settings, postFx: change.enabled };
    saveStore.saveSettings({ postFx: change.enabled });
    syncPostFxUi();
  });
  syncPostFxUi();

  const game = new Game({
    assist: settings.assist,
    levelCount: LEVEL_SLOTS.length,
    onChange: () => syncScreens(),
  });
  const keyboard = createKeyboard();
  const title = new Title({
    onAction: (action: TitleAction) => {
      if (action === 'continue') {
        progress = saveStore.loadProgress();
        startLevel(progress.unlockedTo - 1);
      } else {
        game.openGrid();
      }
    },
  });

  function updateAudioUi(): void {
    const state = audio.debugState();
    app?.setAttribute('data-audio-mode', state.mode);
    app?.setAttribute('data-audio-muted', String(state.muted));
    app?.setAttribute('data-audio-volume', String(state.volume));
    app?.setAttribute('data-audio-started', String(state.loopStarted));
    app?.setAttribute('data-audio-unlocked', String(state.unlocked));
    // Two hooks: data-audio-action owns the mute presentation (label, pressed
    // state) read here, while the single delegated data-game-action listener
    // owns the click. Keeping both keeps a button from looking live while
    // doing nothing; the union also labels a control that only has the click.
    const muteButtons = document.querySelectorAll<HTMLElement>(
      '[data-audio-action="mute"], [data-game-action="mute"]',
    );
    for (const muteButton of muteButtons) {
      // Preserve each button's own wording (HUD "Mute" vs pause "Mute audio").
      const verb = /audio/i.test(muteButton.textContent ?? '') ? ' audio' : '';
      muteButton.textContent = `${state.muted ? 'Unmute' : 'Mute'}${verb}`;
      muteButton.setAttribute('aria-pressed', String(state.muted));
      muteButton.setAttribute(
        'aria-label',
        state.muted ? 'Unmute audio' : 'Mute audio',
      );
    }
    // Input-scoped: #app also carries a data-audio-volume state attribute.
    for (const volume of document.querySelectorAll<HTMLInputElement>(
      'input[data-audio-volume]',
    )) {
      if (Number(volume.value) !== state.volume) {
        volume.value = String(state.volume);
      }
    }
  }

  function screenVisible(name: string | undefined, state: GameState): boolean {
    if (!name) return false;
    if (name === state) return true;
    // The HUD stays behind the pause dialog so resuming feels continuous.
    return name === 'playing' && state === 'paused';
  }

  function syncScreens(): void {
    const state = game.state;
    for (const screen of screens) {
      screen.hidden = !screenVisible(screen.dataset.screen, state);
    }
    title.setVisible(state === 'title');
    app?.setAttribute('data-state', state);
    document.body.dataset.gameState = state;
    document.documentElement.dataset.gameState = state;
    if (state === 'complete') {
      populateCompleteCard();
      recordCompletion();
    }
    if (state === 'epilogue') populateEpilogue();
    if (state === 'grid') renderGrid();
    // The grid and title are shell surfaces: drop the level so their backdrop
    // and debug state come from the preview instead of a frozen run.
    if (state === 'grid' || state === 'title' || state === 'epilogue') {
      exitActiveLevel();
    } else if (state === 'playing' && activeLevelIndex !== game.levelIndex) {
      // Next/start moved the shell's index; load that level instead of leaving
      // a stale sim under the playing screen. startLevel sets activeLevelIndex
      // before game.start(), so its nested notification cannot re-enter here.
      startLevel(game.levelIndex);
    }
  }

  function populateCompleteCard(): void {
    const slot = LEVEL_SLOTS[game.levelIndex];
    if (!activeSim || !activeDef) {
      // Shell-slot levels still get their card and locked line before their
      // authored simulation lands, so the title -> epilogue flow is complete.
      if (!slot) return;
      const persistent = currentSimState().persistent;
      completeCard.update({
        timerTicks: persistent.timerTicks,
        deaths: persistent.deaths,
        sparks: persistent.collectedSparks.length,
        sparkTotal: 3,
        narrativeAfter: narrativeAfterForLevel(slot.id),
        levelId: slot.id,
        levelName: slot.name,
      });
      return;
    }
    const persistent = activeSim.state.persistent;
    completeCard.update({
      timerTicks: persistent.timerTicks,
      deaths: persistent.deaths,
      sparks: persistent.collectedSparks.length,
      sparkTotal: activeDef.sparks.length,
      narrativeAfter: narrativeAfterForLevel(
        activeDef.id,
        activeDef.narrativeAfter,
      ),
      levelId: activeDef.id,
      levelName: activeDef.name,
    });
  }

  function populateEpilogue(): void {
    epilogue.update({
      best: saveStore.loadBest(),
      sparks: saveStore.loadSparks(),
    });
  }

  function exitActiveLevel(): void {
    activeLevelIndex = null;
    if (!activeSim && !activeDef) return;
    activeSim = null;
    activeDef = null;
    assistUsed = false;
    ghostRecorder = null;
    activeGhost = null;
    ghostPlayer.clear();
    setHint('');
    completeCard.reset(DEFAULT_COMPLETE_NARRATIVE);
    resetPreview('day');
  }

  function recordCompletion(): void {
    const slot = LEVEL_SLOTS[game.levelIndex];
    if (!slot) return;
    const completed = progress.completed.includes(slot.id)
      ? progress.completed
      : [...progress.completed, slot.id];
    const unlockedTo = Math.min(
      LEVEL_SLOTS.length,
      Math.max(progress.unlockedTo, game.levelIndex + 2),
    );
    progress = { unlockedTo, completed };
    saveStore.saveProgress(progress);
    // A PB is the level record the grid and epilogue totals read back. Keep
    // the faster run only; the completion still grants its unlock either way.
    if (activeSim) {
      const persistent = activeSim.state.persistent;
      const best = saveStore.loadBest();
      const entry = {
        timeMs: Math.max(0, Math.round((persistent.timerTicks / 60) * 1000)),
        deaths: persistent.deaths,
        assist: activeSim.assist || assistUsed,
      };
      const isPb = !best[slot.id] || entry.timeMs < best[slot.id].timeMs;
      if (isPb) {
        best[slot.id] = entry;
        saveStore.saveBest(best);
        // The PB ghost replaces the stored slot only when it is strictly
        // faster; a tied or slower run leaves the old replay untouched.
        ghostRecorder?.setAssist(entry.assist);
        if (ghostRecorder?.save(saveStore, entry.timeMs)) {
          activeGhost = saveStore.loadGhost(slot.id);
          ghostPlayer.load(activeGhost);
          ghostPlayer.setEnabled(settings.ghost);
        }
      }
    }
    renderGrid();
  }

  /** Sparks are stored as the per-level 3-bit mask the save schema defines. */
  function persistSparkProgress(): void {
    if (!activeSim || !activeDef) return;
    const mask = sparkMask(activeSim.state, activeDef.id);
    const saved = saveStore.loadSparks();
    if (saved[activeDef.id] === mask) return;
    saved[activeDef.id] = mask;
    saveStore.saveSparks(saved);
  }

  function seedSavedSparks(sim: Sim, level: LevelDef): void {
    const saved = saveStore.loadSparks();
    const index = LEVEL_SLOTS.findIndex((slot) => slot.id === level.id);
    const shortKey =
      index >= 0 ? `level-${String(index + 1).padStart(2, '0')}` : null;
    const mask =
      saved[level.id] ??
      (shortKey ? saved[shortKey] : undefined) ??
      (index >= 0 ? saved[String(index + 1)] : undefined) ??
      0;
    if (mask) applySparkMask(sim.state, mask, level.id);
  }

  function renderGrid(): void {
    // Re-read progress so a reload or an external save write is reflected the
    // next time the grid is entered, not only on the boot frame.
    progress = saveStore.loadProgress();
    levelGrid.update({
      progress,
      sparks: saveStore.loadSparks(),
      best: saveStore.loadBest(),
      assist: settings.assist,
    });
  }

  function resetCurrentLevel(): void {
    lastSimEvents = [];
    if (activeSim && activeDef) {
      activeSim = new Sim(activeDef, {
        assist: saveStore.loadSettings().assist,
      });
      seedSavedSparks(activeSim, activeDef);
      assistUsed = activeSim.assist;
      renderer?.setLevel(activeDef);
      renderer?.setAssistCheckpoint(activeSim.assistCheckpoint);
      setMode('day');
      ghostRecorder = new GhostRecorder({
        levelId: activeDef.id,
        assist: activeSim.assist,
      });
      activeGhost = saveStore.loadGhost(activeDef.id);
      ghostPlayer.load(activeGhost);
      ghostPlayer.setEnabled(settings.ghost);
      hud.update(activeSim.state);
      return;
    }
    resetPreview();
  }

  function startLevel(index: number): void {
    const safe = Math.min(
      Math.max(0, Math.trunc(index) || 0),
      LEVEL_SLOTS.length - 1,
    );
    activeLevelIndex = safe;
    const entry = getLevelEntry(safe + 1);
    audio.setMode('day', { playSfx: false });
    previewInput.jumpBufferTicks = 0;
    lastSimEvents = [];
    activeSim = null;
    activeDef = null;
    ghostRecorder = null;
    activeGhost = null;
    ghostPlayer.clear();
    if (entry?.def) {
      activeDef = entry.def;
      activeSim = new Sim(entry.def, {
        assist: saveStore.loadSettings().assist,
      });
      // Collected sparks are level progress, not run state: a replay starts
      // with the saved bitmask already restored.
      seedSavedSparks(activeSim, entry.def);
      assistUsed = activeSim.assist;
      // The preview mirror stays on Day so shell backdrops never inherit Night.
      simState.mode = 'day';
      renderer?.setLevel(entry.def);
      renderer?.setAssistCheckpoint(activeSim.assistCheckpoint);
      renderer?.setMode('day');
      ghostRecorder = new GhostRecorder({
        levelId: entry.def.id,
        assist: activeSim.assist,
      });
      activeGhost = saveStore.loadGhost(entry.def.id);
      ghostPlayer.load(activeGhost);
      ghostPlayer.setEnabled(settings.ghost);
      setHint(entry.def.hints?.[0]?.text ?? '');
      syncModePresentation('day');
      completeCard.reset(
        narrativeAfterForLevel(entry.def.id, entry.def.narrativeAfter),
      );
    } else {
      setHint('');
      resetPreview('day');
    }
    game.start(safe);
    hud.update(currentSimState());
    drawFrame();
  }

  function handleGameAction(
    action: string,
    source: HTMLElement | null,
  ): void {
    switch (action) {
      case 'continue':
        progress = saveStore.loadProgress();
        startLevel(progress.unlockedTo - 1);
        break;
      case 'start-level': {
        const index = Number(source?.dataset.levelIndex ?? 0);
        startLevel(index);
        break;
      }
      case 'grid':
        game.openGrid();
        break;
      case 'pause':
        game.pause();
        break;
      case 'resume':
        game.resume();
        break;
      case 'restart':
        game.restart();
        resetCurrentLevel();
        break;
      case 'mute':
        audio.toggleMuted();
        updateAudioUi();
        break;
      case 'ghost':
      case 'toggle-ghost':
        toggleGhostEnabled();
        break;
      case 'assist':
      case 'toggle-assist':
        toggleAssistEnabled();
        break;
      case 'postfx':
      case 'post-fx':
      case 'toggle-postfx':
        togglePostFxEnabled();
        break;
      case 'complete':
        game.completeLevel();
        break;
      case 'next':
        // The shell owns the next-level-or-epilogue decision; syncScreens
        // loads whichever level it chose.
        game.next();
        break;
      case 'epilogue':
        game.showEpilogue();
        break;
      case 'quit':
        game.quitToGrid();
        break;
      case 'title':
        game.quitToTitle();
        break;
      case 'back':
        game.quitToTitle();
        break;
      default:
        break;
    }
  }

  function updateDebug(sample: KeyboardSample): void {
    const audioState = audio.debugState();
    const simSnapshot = currentSimState();
    const persistent = simSnapshot.persistent;
    const chaser = persistent.chaser ?? null;
    const debugElement = document.querySelector<HTMLElement>('#game-debug');
    if (debugElement) {
      // Keep the whole capped history so a one-tick tap (e.g. a quick
      // ArrowRight or Shift) stays inspectable regardless of read latency.
      debugElement.textContent = JSON.stringify({
        tick: tickCount,
        state: game.state,
        frame: sample.frame,
        pausePressed: sample.pausePressed,
        restartPressed: sample.restartPressed,
        recentFrames: history,
        mode: simSnapshot.mode,
        status: simSnapshot.status,
        simTick: simSnapshot.tick,
        player: { ...persistent.player },
        deaths: persistent.deaths,
        timerTicks: persistent.timerTicks,
        timer: hud.state.timer,
        collectedSparks: [...persistent.collectedSparks],
        sparkMask: activeSim?.sparkMask ?? 0,
        openedDoors: [...persistent.openedDoors],
        activatedCheckpoints: [...persistent.activatedCheckpoints],
        crumbles: simSnapshot.world.crumbles.map((crumble) => ({ ...crumble })),
        chaser: chaser ? { ...chaser } : null,
        chaserX: chaser?.x ?? null,
        lastEvents: [...lastSimEvents],
        respawn: activeSim?.respawnPosition ?? null,
        persistent: {
          deaths: persistent.deaths,
          timerTicks: persistent.timerTicks,
          collectedSparks: [...persistent.collectedSparks],
          openedDoors: [...persistent.openedDoors],
          activatedCheckpoints: [...persistent.activatedCheckpoints],
          chaser: chaser ? { ...chaser } : null,
        },
        assist: settings.assist,
        timeScale: activeSim?.timeScale ?? assistTimeScale(settings.assist),
        checkpoints: activeSim?.checkpoints ?? [],
        assistCheckpoint: activeSim?.assistCheckpoint ?? null,
        background: background(),
        ageOf: activeSim ? activeSim.ageOf() : 0,
        cursorAge: activeSim
          ? activeSim.ageOf(activeSim.rewindBuffer.cursorTick)
          : 0,
        webgl: renderer !== null,
        postFx: renderer?.postFx.getState() ?? null,
        audio: audioState,
        ghost: {
          enabled: ghostPlayer.isEnabled,
          hasGhost: ghostPlayer.hasGhost,
          visible: ghostPlayer.visible,
          index: ghostPlayer.index,
          frameIndex: ghostPlayer.frameIndex,
          length: ghostPlayer.length,
          frameCount: ghostPlayer.length,
          frames: ghostPlayer.frames,
          modes: ghostPlayer.modes,
          frame: ghostPlayer.frame,
          timeMs: ghostPlayer.timeMs,
        },
        history: activeSim
          ? {
              capacity: activeSim.rewindBuffer.capacity,
              headTick: activeSim.rewindBuffer.headTick,
              oldestTick: activeSim.rewindBuffer.oldestTick,
              cursorTick: activeSim.rewindBuffer.cursorTick,
              ageOf: activeSim.rewindBuffer.ageOf(),
              cursorAge: activeSim.rewindBuffer.ageOf(
                activeSim.rewindBuffer.cursorTick,
              ),
            }
          : null,
      });
    }
    app?.setAttribute('data-tick', String(tickCount));
    app?.setAttribute('data-input-frame', JSON.stringify(sample.frame));
    app?.setAttribute('data-move', String(sample.frame.move));
    app?.setAttribute('data-jump-pressed', String(sample.frame.jumpPressed));
    app?.setAttribute('data-jump-held', String(sample.frame.jumpHeld));
    app?.setAttribute('data-swap-pressed', String(sample.frame.swapPressed));
    app?.setAttribute('data-sim-status', simSnapshot.status);
    app?.setAttribute('data-assist', String(settings.assist));
    app?.setAttribute(
      'data-time-scale',
      String(activeSim?.timeScale ?? assistTimeScale(settings.assist)),
    );
    app?.setAttribute(
      'data-speed-scale',
      String(activeSim?.timeScale ?? assistTimeScale(settings.assist)),
    );
    app?.setAttribute(
      'data-checkpoints',
      String(activeSim?.checkpoints.length ?? 0),
    );
    app?.setAttribute('data-deaths', String(persistent.deaths));
    app?.setAttribute('data-timer-ticks', String(persistent.timerTicks));
    app?.setAttribute('data-spark-mask', String(activeSim?.sparkMask ?? 0));
    app?.setAttribute('data-chaser-x', chaser ? String(chaser.x) : '');
    app?.setAttribute('data-ghost-index', String(ghostPlayer.index));
    app?.setAttribute('data-ghost-visible', String(ghostPlayer.visible));
    app?.setAttribute('data-ghost-active', String(ghostPlayer.visible));
    app?.setAttribute('data-ghost-length', String(ghostPlayer.length));
    app?.setAttribute('data-ghost-frames', String(ghostPlayer.frames.length));
    app?.setAttribute('data-audio-mode', audioState.mode);
    app?.setAttribute('data-audio-muted', String(audioState.muted));
    app?.setAttribute('data-audio-volume', String(audioState.volume));
    app?.setAttribute('data-audio-started', String(audioState.loopStarted));
    app?.setAttribute('data-audio-unlocked', String(audioState.unlocked));
    const fx = renderer?.postFx;
    app?.setAttribute('data-postfx', fx?.isEnabled() ? 'on' : 'off');
    app?.setAttribute('data-postfx-auto', String(fx?.isAutoDisabled() ?? false));
    app?.setAttribute('data-postfx-fps', String(fx?.fps ?? 0));
  }

  /**
   * One authored-sim tick with the same presentation and audio reactions as
   * the loop. Shared by the loop and the debug stepping helpers so a probe
   * observes exactly what play observes.
   */
  function stepActiveSim(
    frame: InputFrame | Partial<InputFrame>,
  ): SimEvent[] | null {
    if (!activeSim) return null;
    const before = activeSim.mode;
    const events = activeSim.tick(frame);
    lastSimEvents = [...events];
    ghostRecorder?.record(activeSim.state);
    ghostPlayer.seek(activeSim.tickCount);
    ghostPlayer.updateVisual(activeSim.mode, getPalette(activeSim.mode));
    if (activeSim.mode !== before) {
      // Presentation follows the sim's accepted swap, not the raw press: a
      // cooldown-rejected press must not flip the palette.
      setMode(activeSim.mode);
      audio.toggleMode();
    }
    for (const event of events) {
      audio.handleEvent(event);
      if (event === 'SparkCollected') persistSparkProgress();
      if (event === 'GoalReached') {
        populateCompleteCard();
        game.completeLevel();
      }
    }
    return events;
  }

  function tick(): void {
    const sample = keyboard.sampleAll();
    lastFrame = sample.frame;
    tickCount += 1;
    history.push(sample.frame);
    if (history.length > 240) history.shift();
    if (sample.frame.jumpPressed) previewInput.jumpBufferTicks = 9;
    // A shell preview has no sim, so swap stays a render-layer verb there;
    // an authored level's mode is owned by Sim and must not be double-toggled.
    if (!activeSim && sample.frame.swapPressed) {
      setMode(simState.mode === 'day' ? 'night' : 'day');
    }
    game.handleInput(sample.frame, {
      pausePressed: sample.pausePressed,
      restartPressed: sample.restartPressed,
    });
    if (
      sample.restartPressed &&
      (game.state === 'playing' ||
        game.state === 'paused' ||
        game.state === 'complete')
    ) {
      resetCurrentLevel();
    }
    if (game.state === 'playing' && activeSim) {
      stepActiveSim(sample.frame);
    } else {
      if (
        game.state === 'title' ||
        game.state === 'grid' ||
        game.state === 'playing'
      ) {
        stepPreview(simState, PREVIEW_LEVEL, sample.frame, previewInput, 1 / 60);
      }
      // Swap is a world toggle, not a character action: it flips the loop on
      // every preview screen (the title screen advertises SHIFT / X), while
      // jump stays a playing-only sound.
      if (sample.frame.swapPressed) audio.toggleMode();
      if (game.state === 'playing' && sample.frame.jumpPressed) {
        audio.play('jump');
      }
    }
    hud.update(currentSimState());
    updateDebug(sample);
  }

  function fallbackKillPlane(): number {
    const level = activeDef ?? PREVIEW_LEVEL;
    let lowest = Infinity;
    for (const solid of level.solids) {
      lowest = Math.min(lowest, solid.y);
    }
    return (
      (Number.isFinite(lowest) ? lowest : level.spawn.y) - FALL_OUT_DEPTH
    );
  }

  function createDebugApi(stateFocus: 'game' | 'sim'): HalfLightDebugApi {
    return {
      game,
      keyboard,
      title,
      hud,
      levelGrid,
      pause,
      completeCard,
      epilogue,
      audio,
      audioEngine: audio,
      levels: LEVEL_SLOTS,
      get level(): LevelDef {
        // While a run is live, report the effective level the sim is using so
        // probes see the Assist checkpoint appended by a mid-run toggle.
        return activeSim?.level ?? activeDef ?? PREVIEW_LEVEL;
      },
      get progress(): ProgressState {
        return saveStore.loadProgress();
      },
      get settings(): SettingsState {
        return saveStore.loadSettings();
      },
      get save(): SaveData {
        return saveStore.load();
      },
      get gridTiles(): readonly LevelGridTile[] {
        return levelGrid.tiles.map((tile) => ({ ...tile }));
      },
      get pauseState(): PauseState {
        return pause.getState();
      },
      get completeCardView(): CompleteCardView {
        return { ...completeCard.view };
      },
      get epilogueTotals(): EpilogueTotals {
        return epilogue.getTotals();
      },
      renderGrid,
      getProgress(): ProgressState {
        return saveStore.loadProgress();
      },
      getSettings(): SettingsState {
        return saveStore.loadSettings();
      },
      saveSettings(patch: SettingsPatch): boolean {
        // Probes get the same save path the pause/audio UI uses. The live game
        // keeps its own runtime state, so read the result back via getSettings().
        return saveStore.saveSettings(patch);
      },
      getSave(): SaveData {
        return saveStore.load();
      },
      getBest(): BestState {
        return saveStore.loadBest();
      },
      getGridTiles(): readonly LevelGridTile[] {
        return levelGrid.tiles.map((tile) => ({ ...tile }));
      },
      getPauseState(): PauseState {
        return pause.getState();
      },
      getCompleteCard(): CompleteCardView {
        return { ...completeCard.view };
      },
      getEpilogueTotals(): EpilogueTotals {
        return epilogue.getTotals();
      },
      ghost: ghostPlayer,
      ghostPlayer,
      get ghostRecorder(): GhostRecorder | null {
        return ghostRecorder;
      },
      get ghostData(): GhostData | null {
        return activeGhost ?? ghostPlayer.ghost;
      },
      get ghostFrame(): GhostFrame | null {
        return ghostPlayer.frame;
      },
      get ghostFrames(): readonly number[] {
        return ghostPlayer.frames;
      },
      get ghostIndex(): number {
        return ghostPlayer.index;
      },
      get ghostEnabled(): boolean {
        return ghostPlayer.isEnabled;
      },
      setGhost: setGhostEnabled,
      toggleGhost: toggleGhostEnabled,
      getGhost(): GhostData | null {
        return activeGhost ?? ghostPlayer.ghost;
      },
      getGhostFrames(): readonly number[] {
        return ghostPlayer.frames;
      },
      getGhostFrame(): GhostFrame | null {
        return ghostPlayer.frame;
      },
      getGhostIndex(): number {
        return ghostPlayer.index;
      },
      getGhostRecorder(): GhostRecorder | null {
        return ghostRecorder;
      },
      loadGhost(levelId?: string): GhostData | null {
        const id = levelId ?? activeDef?.id;
        if (!id) return null;
        activeGhost = saveStore.loadGhost(id);
        ghostPlayer.load(activeGhost);
        ghostPlayer.setEnabled(settings.ghost);
        return activeGhost;
      },
      saveGhost(timeMs?: number): boolean {
        if (!ghostRecorder) return false;
        ghostRecorder.setAssist(Boolean(activeSim?.assist) || assistUsed);
        const saved = ghostRecorder.save(
          saveStore,
          timeMs ?? ghostRecorder.timeMs,
        );
        if (saved) {
          activeGhost = saveStore.loadGhost(ghostRecorder.levelId);
          ghostPlayer.load(activeGhost);
          ghostPlayer.setEnabled(settings.ghost);
        }
        return saved;
      },
      setAssist: setAssistEnabled,
      toggleAssist: toggleAssistEnabled,
      get assist(): boolean {
        return settings.assist;
      },
      get assistEnabled(): boolean {
        return settings.assist;
      },
      get timeScale(): number {
        return activeSim?.timeScale ?? assistTimeScale(settings.assist);
      },
      get speedScale(): number {
        return activeSim?.speedScale ?? assistTimeScale(settings.assist);
      },
      getAssist(): boolean {
        return settings.assist;
      },
      getTimeScale(): number {
        return activeSim?.timeScale ?? assistTimeScale(settings.assist);
      },
      get checkpoints(): readonly Vec2[] {
        return activeSim?.checkpoints ?? [];
      },
      get assistCheckpoint(): Vec2 | null {
        return activeSim?.assistCheckpoint ?? null;
      },
      get extraCheckpoint(): Vec2 | null {
        return activeSim?.assistCheckpoint ?? null;
      },
      get effectiveLevel(): LevelDef {
        return activeSim?.level ?? activeDef ?? PREVIEW_LEVEL;
      },
      showEpilogue(): void {
        // The epilogue is only reachable through the complete card (see the
        // transition graph), so route there instead of silently no-oping
        // from title/grid/playing: this helper simulates the finale escape.
        populateEpilogue();
        if (game.state === 'epilogue') return;
        if (game.state === 'complete') {
          game.showEpilogue();
          return;
        }
        if (game.state === 'paused') game.resume();
        if (game.state !== 'playing') {
          startLevel(LEVEL_SLOTS.length - 1);
        }
        game.completeLevel();
        game.showEpilogue();
      },
      get state(): GameState | SimState {
        return stateFocus === 'game' ? game.state : currentSimState();
      },
      get simState(): SimState {
        return currentSimState();
      },
      /** Authored simulation currently on screen; null on shell/preview screens. */
      get sim(): Sim | null {
        return activeSim;
      },
      get activeSim(): Sim | null {
        return activeSim;
      },
      get rewindBuffer(): Sim['rewindBuffer'] | null {
        return activeSim?.rewindBuffer ?? null;
      },
      get buffer(): Sim['rewindBuffer'] | null {
        return activeSim?.rewindBuffer ?? null;
      },
      get chaser(): ChaserState | null {
        return activeSim?.state.persistent.chaser ?? null;
      },
      getChaser(): ChaserState | null {
        return activeSim?.state.persistent.chaser ?? null;
      },
      chaserX(): number | null {
        return activeSim?.state.persistent.chaser?.x ?? null;
      },
      get lastEvents(): readonly SimEvent[] {
        return [...lastSimEvents];
      },
      ageOf(tick?: number): number {
        if (!activeSim) return 0;
        return tick === undefined
          ? activeSim.rewindBuffer.ageOf()
          : activeSim.rewindBuffer.ageOf(tick);
      },
      get renderState(): SimState {
        return currentSimState();
      },
      get tick(): number {
        return tickCount;
      },
      get lastFrame(): InputFrame {
        return { ...lastFrame };
      },
      get inputFrame(): InputFrame {
        return { ...lastFrame };
      },
      get frame(): InputFrame {
        return { ...lastFrame };
      },
      get lastInputFrame(): InputFrame {
        return { ...lastFrame };
      },
      get history(): readonly InputFrame[] {
        return history.map((frame) => ({ ...frame }));
      },
      get renderer(): Renderer | null {
        return renderer;
      },
      get gameRenderer(): Renderer | null {
        return renderer;
      },
      get scene(): Renderer['scene'] | null {
        return renderer?.scene ?? null;
      },
      get camera(): Renderer['camera'] | null {
        return renderer?.camera ?? null;
      },
      get background(): string {
        return background();
      },
      get bg(): string {
        return background();
      },
      get postFx(): PostFx | null {
        return renderer?.postFx ?? null;
      },
      get postFX(): PostFx | null {
        return renderer?.postFx ?? null;
      },
      get fx(): PostFx | null {
        return renderer?.postFx ?? null;
      },
      get postFxEnabled(): boolean {
        return currentPostFxEnabled();
      },
      get postFxAutoDisabled(): boolean {
        return renderer?.postFx.isAutoDisabled() ?? false;
      },
      press(key: string): HalfLightDebugApi {
        keyboard.press(key);
        return this;
      },
      release(key: string): HalfLightDebugApi {
        keyboard.release(key);
        return this;
      },
      sample(): KeyboardSample {
        const sample = keyboard.sampleAll();
        lastFrame = sample.frame;
        return sample;
      },
      startLevel(index: number): void {
        startLevel(index);
      },
      tickSim(frame: Partial<InputFrame> = {}): SimEvent[] | null {
        const events = stepActiveSim(frame);
        lastSimEvents = events ? [...events] : [];
        // Refresh HUD/debug DOM now so a read immediately after stepping
        // never observes the pre-step frame while the loop is paused.
        hud.update(currentSimState());
        updateDebug({
          frame: { ...IDLE_INPUT_FRAME, ...frame },
          pausePressed: false,
          restartPressed: false,
        });
        // The renderer samples trails per rendered frame, so a stepped tick
        // must render here or a burst of steps records no trail history.
        drawFrame();
        return events;
      },
      stepSim(ticks = 1, frame: Partial<InputFrame> = {}): SimEvent[] | null {
        if (!activeSim) return null;
        const count = Math.max(0, Math.trunc(ticks) || 0);
        const events: SimEvent[] = [];
        for (let index = 0; index < count; index += 1) {
          // Presses are edges: a held frame object swaps or jumps once, then
          // the remaining ticks carry only its held axes (keyboard semantics).
          const tickFrame =
            index === 0
              ? frame
              : { ...frame, swapPressed: false, jumpPressed: false };
          events.push(...(stepActiveSim(tickFrame) ?? []));
          // Render per tick for the same reason tickSim does: trail samples
          // are recorded from rendered frames, not from sim ticks.
          drawFrame();
        }
        // The whole step's events, not just the final tick's, so a DOM-only
        // read after a scripted tape still sees ChaserEscaped/GoalReached.
        lastSimEvents = [...events];
        hud.update(currentSimState());
        updateDebug({
          frame: { ...IDLE_INPUT_FRAME, ...frame },
          pausePressed: false,
          restartPressed: false,
        });
        drawFrame();
        return events;
      },
      getState(): SimState {
        return currentSimState();
      },
      getGameState(): GameState {
        return game.state;
      },
      get levelIndex(): number {
        return game.levelIndex;
      },
      getLevelIndex(): number {
        return game.levelIndex;
      },
      getHudState(): HudState {
        return hud.state;
      },
      getHud(): Hud {
        return hud;
      },
      collectSpark(index: number = -1): boolean {
        if (!activeSim) return false;
        // No index (the -1 default) means "next uncollected", not "retry 0":
        // repeated setup/probe calls must collect 0, 1, 2 and then report full.
        const collected =
          index < 0
            ? activeSim.collectNextSpark()
            : activeSim.collectSparkAt(index);
        if (collected) persistSparkProgress();
        hud.update(activeSim.state);
        return collected;
      },
      activateCheckpoint(index: number = 0): boolean {
        if (!activeSim) return false;
        const activated = activeSim.activateCheckpointAt(index);
        hud.update(activeSim.state);
        return activated;
      },
      die(): boolean {
        if (!activeSim) return false;
        const died = activeSim.die();
        hud.update(activeSim.state);
        return died;
      },
      kill(): boolean {
        if (!activeSim) return false;
        const died = activeSim.kill();
        hud.update(activeSim.state);
        return died;
      },
      respawn(): void {
        activeSim?.respawnNow();
        hud.update(currentSimState());
      },
      openDoor(): boolean {
        if (!activeSim || !activeDef) return false;
        const opened = openDoor(activeSim.state, activeDef.id);
        hud.update(activeSim.state);
        return opened;
      },
      isDoorOpen(): boolean {
        if (!activeSim || !activeDef) return false;
        return isDoorOpen(activeSim.state, activeDef.id);
      },
      getRespawn(): { x: number; y: number } {
        return activeSim?.respawnPosition ?? {
          x: (activeDef ?? PREVIEW_LEVEL).spawn.x,
          y: (activeDef ?? PREVIEW_LEVEL).spawn.y,
        };
      },
      getSparkMask(): number {
        return activeSim?.sparkMask ?? 0;
      },
      getKillPlane(): number {
        return activeSim?.killPlane ?? fallbackKillPlane();
      },
      getDebugInfo(): RendererDebugInfo | null {
        return renderer?.getDebugInfo() ?? null;
      },
      getBackground(): string {
        return background();
      },
      getBackgroundHex(): string {
        return background();
      },
      setMode,
      toggleMode(): GameMode {
        return setMode(
          currentSimState().mode === 'day' ? 'night' : 'day',
        );
      },
      getPostFx(): PostFx | null {
        return renderer?.postFx ?? null;
      },
      getPostFxState(): PostFxDebugState | null {
        return renderer?.postFx.getState(renderer.info.render.calls) ?? null;
      },
      setPostFx(enabled: boolean): boolean {
        return setPostFxEnabled(enabled);
      },
      togglePostFx(): boolean {
        return togglePostFxEnabled();
      },
      forceFps(fps: number, seconds?: number): boolean {
        return renderer?.postFx.debugForceFps(fps, seconds) ?? false;
      },
      debugForceFps(fps: number, seconds?: number): boolean {
        return renderer?.postFx.debugForceFps(fps, seconds) ?? false;
      },
      simulateLowFps(fps: number, seconds?: number): boolean {
        return renderer?.postFx.debugForceFps(fps, seconds) ?? false;
      },
      setPlayer(x: number, y: number): void {
        if (activeSim) {
          activeSim.setPlayer({ x, y });
          return;
        }
        simState.persistent.player.x = x;
        simState.persistent.player.y = y;
      },
      playerScreen(): { x: number; y: number } {
        return renderer?.getPlayerNdc() ?? { x: 0, y: 0 };
      },
      palette: {
        day: DAY_PALETTE,
        night: NIGHT_PALETTE,
        get current() {
          return getPalette(currentSimState().mode);
        },
        get background() {
          return getPalette(currentSimState().mode).background;
        },
        get: getPalette,
      },
      palettes: PALETTES,
      trail: {
        fresh: TRAIL_FRESH_COLOR,
        mid: TRAIL_MID_COLOR,
        old: TRAIL_OLD_COLOR,
        hotSeconds: TRAIL_HOT_SECONDS,
        hotTicks: TRAIL_HOT_TICKS,
        maxAgeSeconds: TRAIL_MAX_AGE_SECONDS,
        maxAgeTicks: TRAIL_MAX_AGE_TICKS,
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
        ageTicks: trailAgeTicks,
        ageSeconds: trailAgeSeconds,
      },
      trailColor,
      trailColorBanded,
      trailColorHex: trailColor,
      trailColorAt: trailColor,
      trailColorCss,
      trailColorRgb,
      trailColorForAgeTicks,
      trailAgeTicks,
      trailAgeSeconds,
      trailColors: TRAIL_COLORS,
      trailFresh: TRAIL_FRESH_COLOR,
      trailMid: TRAIL_MID_COLOR,
      trailOld: TRAIL_OLD_COLOR,
      trailHotSeconds: TRAIL_HOT_SECONDS,
      trailHotTicks: TRAIL_HOT_TICKS,
      trailMaxAgeTicks: TRAIL_MAX_AGE_TICKS,
    };
  }

  const shellApi = createDebugApi('game');
  const rendererApi = createDebugApi('sim');

  document.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    if (!target || typeof target.closest !== 'function') return;
    const control = target.closest<HTMLElement>('[data-game-action]');
    if (!control) return;
    handleGameAction(control.dataset.gameAction ?? '', control);
  });

  const debugWindow = window as DebugWindow;
  document.addEventListener('input', (event) => {
    const target = event.target as Element | null;
    if (!target || typeof target.closest !== 'function') return;
    const slider = target.closest<HTMLInputElement>('[data-audio-volume]');
    if (slider) audio.setVolume(Number(slider.value));
  });

  const unlockAudio = (): void => {
    if (!audio.isUnlocked) audio.unlock();
    audio.start();
  };
  document.addEventListener('pointerdown', unlockAudio, true);
  document.addEventListener('keydown', unlockAudio, true);
  audio.subscribe(() => updateAudioUi());
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.halfLight = shellApi;
  globals.__halfLight = rendererApi;
  globals.__HALF_LIGHT__ = rendererApi;
  globals.__game = game;
  globals.__keyboard = keyboard;
  globals.game = game;
  globals.keyboard = keyboard;
  globals.halfLightGame = game;
  globals.__renderer = renderer;
  globals.__gameRenderer = renderer;
  globals.__scene = renderer?.scene ?? null;
  globals.__camera = renderer?.camera ?? null;
  globals.__trailColor = trailColor;
  globals.trailColor = trailColor;
  globals.getTrailColor = trailColor;
  globals.trailColorForAge = trailColor;
  globals.trailColorBanded = trailColorBanded;
  globals.trailColorRgb = trailColorRgb;
  globals.trailColorForAgeTicks = trailColorForAgeTicks;
  globals.trailAgeTicks = trailAgeTicks;
  globals.trailAgeSeconds = trailAgeSeconds;
  globals.getPalette = getPalette;
  const sharedPostFx = renderer?.postFx ?? null;
  globals.postFx = sharedPostFx;
  globals.postFX = sharedPostFx;
  globals.__postFx = sharedPostFx;
  globals.halfLightPostFx = sharedPostFx;
  globals.setPostFx = setPostFxEnabled;
  globals.setPostFX = setPostFxEnabled;
  globals.togglePostFx = togglePostFxEnabled;
  globals.forceFps = (fps: number, seconds?: number): boolean =>
    renderer?.postFx.debugForceFps(fps, seconds) ?? false;
  globals.debugForceFps = globals.forceFps;
  globals.renderer = renderer;
  globals.scene = renderer?.scene ?? null;
  globals.camera = renderer?.camera ?? null;
  globals.audio = audio;
  globals.__audio = audio;
  globals.__audioEngine = audio;
  globals.halfLightAudio = audio;
  globals.halfLightAudioEngine = audio;
  debugWindow.__halfLight = rendererApi;
  debugWindow.__HALF_LIGHT__ = rendererApi;
  debugWindow.halfLight = shellApi;
  debugWindow.__postFx = sharedPostFx;
  debugWindow.postFx = sharedPostFx;
  debugWindow.halfLightPostFx = sharedPostFx;

  renderGrid();
  syncScreens();
  updateAudioUi();
  drawFrame();

  startLoop(
    canvas,
    {
      tick,
      render: drawFrame,
      resize: (width, height, pixelRatio) => {
        if (renderer) renderer.resize(width, height, pixelRatio);
        else {
          const state = currentSimState();
          drawFallback(
            canvas,
            state.mode,
            state,
            (activeDef ?? PREVIEW_LEVEL).spawn.x,
            ghostPlayer.visible
              ? {
                  x: ghostPlayer.x,
                  y: ghostPlayer.y,
                  spawnY: (activeDef ?? PREVIEW_LEVEL).spawn.y,
                }
              : null,
          );
        }
      },
    },
    // Read every frame, so Assist toggled from pause changes wall-time
    // consumption immediately while ticks stay at exactly 1/60 s.
    { timeScale: () => assistTimeScale(settings.assist) },
  );
}

boot();
