import { LEVEL_COUNT } from '../levels/index.ts';
import type { InputFrame } from '../input/InputFrame';

/**
 * Screens the shell can show. Gameplay systems plug into `Playing`; the shell
 * owns every transition so UI, input and future sim code share one source of
 * truth for "what is on screen right now".
 */
export const GAME_STATES = [
  'title',
  'grid',
  'playing',
  'paused',
  'complete',
  'epilogue',
] as const;

export type GameState = (typeof GAME_STATES)[number];
export type GameScreen = GameState;
export type GamePhase = GameState;

export const GAME_STATE_LABELS: Readonly<Record<GameState, string>> = {
  title: 'Title',
  grid: 'Grid',
  playing: 'Playing',
  paused: 'Paused',
  complete: 'Complete',
  epilogue: 'Epilogue',
};

/**
 * Assist consumes wall time at 0.75x while the simulation keeps stepping in
 * exact 1/60 s ticks. This is a shell-level scale, never a sim dt.
 */
export const ASSIST_SPEED_SCALE = 0.75;
export const ASSIST_TIME_SCALE = ASSIST_SPEED_SCALE;
export const ASSIST_SPEED = ASSIST_SPEED_SCALE;

export function assistTimeScale(enabled: boolean): number {
  return enabled ? ASSIST_SPEED_SCALE : 1;
}

export const assistSpeedScale = assistTimeScale;
export const timeScaleForAssist = assistTimeScale;

/**
 * Allowed screen transitions. Keeping the graph declarative makes impossible
 * flows (Title → Paused, Grid → Complete) fail loudly in tests instead of
 * producing a screen with no matching overlay.
 */
export const GAME_TRANSITIONS: Readonly<
  Record<GameState, readonly GameState[]>
> = {
  title: ['grid', 'playing'],
  grid: ['title', 'playing'],
  playing: ['paused', 'complete', 'grid', 'title'],
  paused: ['playing', 'grid', 'title'],
  complete: ['playing', 'grid', 'epilogue'],
  epilogue: ['title', 'grid', 'playing'],
};

export type GameAction =
  | 'continue'
  | 'start'
  | 'grid'
  | 'pause'
  | 'resume'
  | 'toggle-pause'
  | 'assist'
  | 'toggle-assist'
  | 'restart'
  | 'complete'
  | 'next'
  | 'epilogue'
  | 'quit'
  | 'title'
  | 'back';

export interface GameSnapshot {
  state: GameState;
  previousState: GameState | null;
  levelIndex: number;
}

export interface GameInputActions {
  pausePressed?: boolean;
  restartPressed?: boolean;
}

export type GameChangeListener = (
  state: GameState,
  previousState: GameState | null,
  snapshot: GameSnapshot,
) => void;

export interface GameOptions {
  initialState?: GameState;
  levelIndex?: number;
  /** Ordered level count for Next; defaults to the authored registry. */
  levelCount?: number;
  assist?: boolean;
  onChange?: GameChangeListener;
}

export function isGameState(value: unknown): value is GameState {
  return (
    typeof value === 'string' && (GAME_STATES as readonly string[]).includes(value)
  );
}

export function canTransition(from: GameState, to: GameState): boolean {
  if (from === to) return true;
  return GAME_TRANSITIONS[from].includes(to);
}

export class Game {
  static readonly states = GAME_STATES;
  static readonly transitions = GAME_TRANSITIONS;
  static readonly labels = GAME_STATE_LABELS;
  static readonly STATES = GAME_STATES;
  static readonly TRANSITIONS = GAME_TRANSITIONS;
  static readonly initial: GameState = 'title';
  static readonly isState = isGameState;
  static readonly canTransition = canTransition;
  static readonly assistSpeedScale = ASSIST_SPEED_SCALE;
  static readonly ASSIST_SPEED_SCALE = ASSIST_SPEED_SCALE;
  static create(options?: GameOptions): Game {
    return new Game(options);
  }

  private stateValue: GameState;
  private previousStateValue: GameState | null = null;
  private levelIndexValue: number;
  private levelCountValue: number;
  private assistValue: boolean;
  private readonly listeners = new Set<GameChangeListener>();
  private readonly onChange?: GameChangeListener;

  constructor(options: GameOptions = {}) {
    this.stateValue = options.initialState ?? 'title';
    this.levelIndexValue = Math.max(
      0,
      Math.trunc(options.levelIndex ?? 0),
    );
    this.levelCountValue = Math.max(
      1,
      Math.trunc(options.levelCount ?? LEVEL_COUNT) || 1,
    );
    this.assistValue = options.assist === true;
    this.onChange = options.onChange;
  }

  get state(): GameState {
    return this.stateValue;
  }

  get currentState(): GameState {
    return this.stateValue;
  }

  get screen(): GameState {
    return this.stateValue;
  }

  is(state: GameState): boolean {
    return this.stateValue === state;
  }

  /** Alias for renderers that read `game.current`. */
  get current(): GameState {
    return this.stateValue;
  }

  get previousState(): GameState | null {
    return this.previousStateValue;
  }

  get levelIndex(): number {
    return this.levelIndexValue;
  }

  get level(): number {
    return this.levelIndexValue;
  }

  /** Ordered level count the shell is playing through. */
  get levelCount(): number {
    return this.levelCountValue;
  }

  /** True when Next from the completed level has a level to move to. */
  get hasNextLevel(): boolean {
    return this.levelIndexValue + 1 < this.levelCountValue;
  }

  /** Assist is a shell setting; the speed scale and sim depth derive from it. */
  get assist(): boolean {
    return this.assistValue;
  }

  set assist(enabled: boolean) {
    this.setAssist(enabled);
  }

  get assistEnabled(): boolean {
    return this.assistValue;
  }

  /** Wall time multiplier applied by the fixed-step accumulator. */
  get timeScale(): number {
    return assistTimeScale(this.assistValue);
  }

  get speedScale(): number {
    return this.timeScale;
  }

  setAssist(enabled: boolean): boolean {
    this.assistValue = Boolean(enabled);
    return this.assistValue;
  }

  toggleAssist(): boolean {
    return this.setAssist(!this.assistValue);
  }

  get isPlaying(): boolean {
    return this.stateValue === 'playing';
  }

  get isPaused(): boolean {
    return this.stateValue === 'paused';
  }

  get isTitle(): boolean {
    return this.stateValue === 'title';
  }

  snapshot(): GameSnapshot {
    return {
      state: this.stateValue,
      previousState: this.previousStateValue,
      levelIndex: this.levelIndexValue,
    };
  }

  subscribe(listener: GameChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Declarative transition; invalid or no-op moves leave the game untouched. */
  transitionTo(next: GameState): boolean {
    return this.transition(next);
  }

  transition(next: GameState): boolean {
    if (!isGameState(next)) return false;
    if (next === this.stateValue) return false;
    if (!canTransition(this.stateValue, next)) return false;

    const previous = this.stateValue;
    this.previousStateValue = previous;
    this.stateValue = next;
    this.notify(previous);
    return true;
  }

  setLevel(levelIndex: number): this {
    this.levelIndexValue = Math.max(0, Math.trunc(levelIndex) || 0);
    return this;
  }

  start(levelIndex: number = this.levelIndexValue): boolean {
    this.setLevel(levelIndex);
    return this.transition('playing');
  }

  startGame(levelIndex: number = this.levelIndexValue): boolean {
    return this.start(levelIndex);
  }

  showTitle(): boolean {
    return this.quitToTitle();
  }

  showGrid(): boolean {
    return this.openGrid();
  }

  showComplete(): boolean {
    return this.completeLevel();
  }

  pauseGame(): boolean {
    return this.pause();
  }

  resumeGame(): boolean {
    return this.resume();
  }

  restartLevel(): boolean {
    return this.restart();
  }

  startLevel(levelIndex: number): boolean {
    return this.start(levelIndex);
  }

  continueGame(): boolean {
    return this.start(this.levelIndexValue);
  }

  openGrid(): boolean {
    return this.transition('grid');
  }

  pause(): boolean {
    if (this.stateValue !== 'playing') return false;
    return this.transition('paused');
  }

  resume(): boolean {
    if (this.stateValue !== 'paused') return false;
    return this.transition('playing');
  }

  togglePause(): boolean {
    if (this.stateValue === 'playing') return this.pause();
    if (this.stateValue === 'paused') return this.resume();
    return false;
  }

  /**
   * Restart keeps the level and returns to Playing. Restarting while already
   * playing is a meaningful no-op transition, so it still notifies listeners.
   */
  restart(): boolean {
    if (this.stateValue === 'playing') {
      this.previousStateValue = 'playing';
      this.notify('playing');
      return true;
    }
    if (this.stateValue === 'paused' || this.stateValue === 'complete') {
      return this.transition('playing');
    }
    return false;
  }

  completeLevel(): boolean {
    return this.transition('complete');
  }

  complete(): boolean {
    return this.completeLevel();
  }

  epilogue(): boolean {
    return this.showEpilogue();
  }

  /**
   * Advance the completion card. An early level moves the run to the next one;
   * only the last level in `levelCount` ends on the epilogue screen.
   */
  next(): boolean {
    if (this.stateValue !== 'complete') return false;
    if (this.hasNextLevel) {
      this.setLevel(this.levelIndexValue + 1);
      return this.transition('playing');
    }
    return this.transition('epilogue');
  }

  showEpilogue(): boolean {
    return this.transition('epilogue');
  }

  quitToGrid(): boolean {
    if (this.stateValue === 'grid') return false;
    return this.transition('grid');
  }

  quitToTitle(): boolean {
    if (this.stateValue === 'title') return false;
    return this.transition('title');
  }

  /** Apply shell edges sampled from the keyboard on the same tick as the frame. */
  handleInput(frame: InputFrame, actions: GameInputActions = {}): GameState {
    // Movement, jump and swap are sim concerns; the shell only reads shell
    // edges. The frame parameter keeps one call site for every tick.
    void frame;
    if (actions.pausePressed) this.togglePause();
    if (
      actions.restartPressed &&
      (this.stateValue === 'playing' ||
        this.stateValue === 'paused' ||
        this.stateValue === 'complete')
    ) {
      this.restart();
    }
    return this.stateValue;
  }

  dispatch(action: GameAction | string): boolean {
    switch (action) {
      case 'continue':
        return this.continueGame();
      case 'start':
        return this.start();
      case 'grid':
        return this.openGrid();
      case 'pause':
        return this.pause();
      case 'resume':
        return this.resume();
      case 'toggle-pause':
        return this.togglePause();
      case 'assist':
      case 'toggle-assist':
        this.toggleAssist();
        return true;
      case 'restart':
        return this.restart();
      case 'complete':
        return this.completeLevel();
      case 'next':
        return this.next();
      case 'epilogue':
        return this.showEpilogue();
      case 'quit':
        return this.quitToGrid();
      case 'title':
        return this.quitToTitle();
      case 'back':
        return this.stateValue === 'grid'
          ? this.quitToTitle()
          : this.quitToGrid();
      default:
        return false;
    }
  }

  private notify(previous: GameState): void {
    const snapshot = this.snapshot();
    this.onChange?.(this.stateValue, previous, snapshot);
    for (const listener of this.listeners) {
      listener(this.stateValue, previous, snapshot);
    }
  }
}

/** Runtime mirror for validators and JS probes; the type above stays canonical. */
export const GameState = {
  states: GAME_STATES,
  transitions: GAME_TRANSITIONS,
  labels: GAME_STATE_LABELS,
  initial: 'title' as GameState,
  assistSpeedScale: ASSIST_SPEED_SCALE,
  assistTimeScale,
  is: isGameState,
  can: canTransition,
} as const;

export const createGame = (options?: GameOptions): Game => new Game(options);
export const GAME_SCREENS = GAME_STATES;
export const createStateMachine = createGame;

export default Game;
