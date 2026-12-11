import * as THREE from 'three';
import {
  Game,
  type GameState,
} from './game/Game';
import { startLoop } from './game/Loop';
import {
  createKeyboard,
  type Keyboard,
  type KeyboardSample,
} from './input/Keyboard';
import { IDLE_INPUT_FRAME, type InputFrame } from './input/InputFrame';
import { SaveStore } from './storage/SaveStore';
import { Title, type TitleAction } from './ui/Title';

const PALETTE = {
  cream: '#f7ecd2',
  coral: '#ef7d65',
  amber: '#f0b44e',
  ink: '#22304a',
  mint: '#9fe8cd',
} as const;

const VIEW_HEIGHT = 10;

interface LevelSlot {
  id: string;
  name: string;
}

/**
 * Shell-only level slots. The real LevelDef modules replace these names as
 * content lands; the grid and continue button need stable ids now so progress
 * can be saved from the complete screen.
 */
const LEVEL_SLOTS: readonly LevelSlot[] = [
  { id: 'level-01-swap', name: 'Swap' },
  { id: 'level-02-momentum', name: 'Momentum' },
  { id: 'level-03-the-elevator', name: 'The elevator' },
  { id: 'level-04-the-stalker', name: 'The stalker' },
  { id: 'level-05-the-bridge', name: 'The bridge' },
  { id: 'level-06-the-cannon', name: 'The cannon' },
  { id: 'level-07-the-window', name: 'The window' },
  { id: 'level-08-the-chain', name: 'The chain' },
  { id: 'level-09-the-knot', name: 'The knot' },
  { id: 'level-10-the-finale', name: 'The finale' },
];

interface SceneView {
  canvas: HTMLCanvasElement;
  render(): void;
  resize(width: number, height: number, pixelRatio: number): void;
}

function canUseWebGL(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

/** Ambient title backdrop: flat shapes only, no text (the DOM owns the title). */
function createThreeScene(canvas: HTMLCanvasElement): SceneView | null {
  try {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(PALETTE.cream);

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    camera.position.z = 10;

    const coral = new THREE.MeshBasicMaterial({ color: PALETTE.coral });
    const amber = new THREE.MeshBasicMaterial({ color: PALETTE.amber });

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.7), coral);
    ground.position.set(0, -2.4, 0);
    scene.add(ground);

    const ledge = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.45), amber);
    ledge.position.set(-2.6, -1.2, 0.1);
    scene.add(ledge);

    const block = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.4), coral);
    block.position.set(3.1, -0.8, 0.1);
    scene.add(block);

    const wisp = new THREE.Group();
    wisp.position.set(3.6, 0.5, 0.3);
    const halo = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 32),
      new THREE.MeshBasicMaterial({
        color: PALETTE.mint,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      }),
    );
    const core = new THREE.Mesh(
      new THREE.CircleGeometry(0.26, 32),
      new THREE.MeshBasicMaterial({ color: '#eafff6' }),
    );
    wisp.add(halo, core);
    scene.add(wisp);

    return {
      canvas,
      render(): void {
        const now = performance.now();
        // Presentation-only drift; the simulation clock never reads this.
        wisp.position.y = 0.5 + Math.sin(now / 680) * 0.06;
        renderer.render(scene, camera);
      },
      resize(width: number, height: number, pixelRatio: number): void {
        const halfHeight = VIEW_HEIGHT / 2;
        const halfWidth = halfHeight * (width / height);
        camera.left = -halfWidth;
        camera.right = halfWidth;
        camera.top = halfHeight;
        camera.bottom = -halfHeight;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(width, height, false);
      },
    };
  } catch {
    return null;
  }
}

function createFallbackScene(source: HTMLCanvasElement): SceneView {
  let canvas = source;
  let context = canvas.getContext('2d');
  if (!context) {
    // A canvas that already handed out a WebGL context cannot switch to 2D.
    canvas = source.cloneNode(false) as HTMLCanvasElement;
    source.replaceWith(canvas);
    context = canvas.getContext('2d');
  }
  const context2d = context;
  let width = 1;
  let height = 1;
  let ratio = 1;

  return {
    canvas,
    render(): void {
      if (!context2d) return;
      context2d.setTransform(ratio, 0, 0, ratio, 0, 0);
      context2d.fillStyle = PALETTE.cream;
      context2d.fillRect(0, 0, width, height);

      context2d.fillStyle = PALETTE.coral;
      context2d.fillRect(width * 0.08, height * 0.72, width * 0.84, height * 0.03);
      context2d.fillStyle = PALETTE.amber;
      context2d.fillRect(width * 0.2, height * 0.66, width * 0.24, height * 0.018);
      context2d.beginPath();
      context2d.arc(
        width * 0.8,
        height * 0.57,
        Math.min(width, height) * 0.022,
        0,
        Math.PI * 2,
      );
      context2d.fillStyle = PALETTE.mint;
      context2d.fill();
    },
    resize(nextWidth: number, nextHeight: number, pixelRatio: number): void {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      ratio = Math.max(0.5, pixelRatio);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      this.render();
    },
  };
}

interface HalfLightDebugApi {
  readonly game: Game;
  readonly keyboard: Keyboard;
  readonly title: Title;
  readonly levels: readonly LevelSlot[];
  readonly state: GameState;
  readonly tick: number;
  readonly lastFrame: InputFrame;
  readonly inputFrame: InputFrame;
  readonly frame: InputFrame;
  readonly lastInputFrame: InputFrame;
  readonly history: readonly InputFrame[];
  press(key: string): this;
  release(key: string): this;
  sample(): KeyboardSample;
  startLevel(index: number): void;
}

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (!canvas) throw new Error('#game canvas is missing from index.html');
  const app = document.querySelector<HTMLElement>('#app');
  const gridElement = document.querySelector<HTMLElement>('#level-grid');
  if (!app || !gridElement) {
    throw new Error('The game shell markup is missing from index.html');
  }

  const screens = Array.from(
    document.querySelectorAll<HTMLElement>('[data-screen]'),
  );
  const saveStore = new SaveStore();
  let progress = saveStore.loadProgress();
  let tickCount = 0;
  let lastFrame: InputFrame = { ...IDLE_INPUT_FRAME };
  const history: InputFrame[] = [];

  const game = new Game({ onChange: () => syncScreens() });
  const keyboard = createKeyboard();
  const title = new Title({
    onAction: (action: TitleAction) => {
      if (action === 'continue') {
        startLevel(progress.unlockedTo - 1);
      } else {
        game.openGrid();
      }
    },
  });
  let debugApi: HalfLightDebugApi;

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
    if (state === 'complete') recordCompletion();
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
    if (
      completed.length === progress.completed.length &&
      unlockedTo === progress.unlockedTo
    ) {
      return;
    }
    progress = { unlockedTo, completed };
    saveStore.saveProgress(progress);
    renderGrid();
  }

  function renderGrid(): void {
    if (!gridElement) return;
    const fragment = document.createDocumentFragment();
    LEVEL_SLOTS.forEach((slot, index) => {
      const locked = index + 1 > progress.unlockedTo;
      const completed = progress.completed.includes(slot.id);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'level-tile';
      button.dataset.gameAction = 'start-level';
      button.dataset.levelIndex = String(index);
      button.disabled = locked;
      if (locked) button.setAttribute('aria-disabled', 'true');

      const number = document.createElement('span');
      number.className = 'level-tile-number';
      number.textContent = `LEVEL ${String(index + 1).padStart(2, '0')}`;

      const name = document.createElement('span');
      name.className = 'level-tile-name';
      name.textContent = slot.name;

      const meta = document.createElement('span');
      meta.className = 'level-tile-meta';
      meta.textContent = locked ? 'Locked' : completed ? 'Completed' : 'Unlocked';

      button.append(number, name, meta);
      fragment.append(button);
    });
    gridElement.replaceChildren(fragment);
  }

  function startLevel(index: number): void {
    const safe = Math.min(
      Math.max(0, Math.trunc(index) || 0),
      LEVEL_SLOTS.length - 1,
    );
    game.start(safe);
  }

  function handleGameAction(
    action: string,
    source: HTMLElement | null,
  ): void {
    switch (action) {
      case 'continue':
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
        break;
      case 'complete':
        game.completeLevel();
        break;
      case 'next':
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
      });
    }
    app?.setAttribute('data-tick', String(tickCount));
    app?.setAttribute('data-input-frame', JSON.stringify(sample.frame));
    app?.setAttribute('data-move', String(sample.frame.move));
    app?.setAttribute('data-jump-pressed', String(sample.frame.jumpPressed));
    app?.setAttribute('data-jump-held', String(sample.frame.jumpHeld));
    app?.setAttribute('data-swap-pressed', String(sample.frame.swapPressed));
  }

  function tick(): void {
    const sample = keyboard.sampleAll();
    lastFrame = sample.frame;
    tickCount += 1;
    history.push(sample.frame);
    if (history.length > 240) history.shift();
    game.handleInput(sample.frame, {
      pausePressed: sample.pausePressed,
      restartPressed: sample.restartPressed,
    });
    updateDebug(sample);
  }

  debugApi = {
    game,
    keyboard,
    title,
    levels: LEVEL_SLOTS,
    get state(): GameState {
      return game.state;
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
  };

  document.addEventListener('click', (event) => {
    const target = event.target as Element | null;
    if (!target || typeof target.closest !== 'function') return;
    const control = target.closest<HTMLElement>('[data-game-action]');
    if (!control) return;
    handleGameAction(control.dataset.gameAction ?? '', control);
  });

  const globals = globalThis as unknown as Record<string, unknown>;
  globals.halfLight = debugApi;
  globals.__halfLight = debugApi;
  globals.__game = game;
  globals.__keyboard = keyboard;
  globals.game = game;
  globals.keyboard = keyboard;
  globals.halfLightGame = game;

  renderGrid();
  syncScreens();

  const threeScene = canUseWebGL() ? createThreeScene(canvas) : null;
  const scene = threeScene ?? createFallbackScene(canvas);

  startLoop(scene.canvas, {
    tick,
    render: () => scene.render(),
    resize: (width, height, pixelRatio) => {
      scene.resize(width, height, pixelRatio);
    },
  });
}

boot();
