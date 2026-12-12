import {
  createInputFrame,
  type InputFrame,
  type MoveAxis,
} from './InputFrame.ts';

/**
 * The keyboard verbs the sampler can report, in binding order. The union is
 * derived from this list so runtime membership and the type cannot drift.
 */
export const KEYBOARD_ACTIONS = [
  'left',
  'right',
  'jump',
  'swap',
  'pause',
  'restart',
] as const;

export type KeyboardAction = (typeof KEYBOARD_ACTIONS)[number];

/**
 * Every spelling a browser can report for a key. `code` wins over `key` when
 * both exist, so a Shift press is still a swap while another key is held.
 */
export const KEY_BINDINGS = {
  left: ['ArrowLeft', 'KeyA', 'a', 'A'],
  right: ['ArrowRight', 'KeyD', 'd', 'D'],
  jump: ['Space', 'Spacebar', 'ArrowUp', 'Up', ' '],
  swap: ['Shift', 'ShiftLeft', 'ShiftRight', 'KeyX', 'x', 'X'],
  pause: ['Escape', 'Esc'],
  restart: ['KeyR', 'r', 'R'],
} as const satisfies Record<KeyboardAction, readonly string[]>;

const KEY_TO_ACTION: Readonly<Record<string, KeyboardAction>> = (() => {
  // A null prototype keeps Object.prototype names (toString, constructor, ...)
  // from resolving as if they were mapped keys.
  const map: Record<string, KeyboardAction> = Object.create(null);
  for (const action of KEYBOARD_ACTIONS) {
    for (const key of KEY_BINDINGS[action]) {
      map[key] = action;
      map[key.toLowerCase()] = action;
    }
  }
  return map;
})();

/** Map an event `code` or `key` value onto a game action. */
export function resolveKeyboardAction(key: string): KeyboardAction | null {
  return KEY_TO_ACTION[key] ?? KEY_TO_ACTION[key.toLowerCase()] ?? null;
}

/**
 * True only for an action name. Key spellings (ArrowRight, KeyA, ...) are
 * translated by resolveKeyboardAction; they are not actions themselves, so a
 * caller that trusts this guard never looks a spelling up in an action-keyed
 * set.
 */
export function isKeyboardAction(value: unknown): value is KeyboardAction {
  return (
    typeof value === 'string' &&
    (KEYBOARD_ACTIONS as readonly string[]).includes(value)
  );
}

/** Accept either door: a key/code spelling or an action name. */
function coerceKeyboardAction(value: string): KeyboardAction | null {
  return resolveKeyboardAction(value) ?? (isKeyboardAction(value) ? value : null);
}

export interface KeyboardEventLike {
  code?: string;
  key?: string;
  repeat?: boolean;
  preventDefault?: () => void;
}

/** The subset of Window that the sampler needs; tests can pass a stub. */
export interface KeyboardTarget {
  addEventListener(
    type: 'keydown' | 'keyup' | 'blur',
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: 'keydown' | 'keyup' | 'blur',
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
}

export interface KeyboardSample {
  frame: InputFrame;
  pausePressed: boolean;
  restartPressed: boolean;
}

function resolveEventAction(event: KeyboardEventLike): KeyboardAction | null {
  if (event.code) {
    const byCode = resolveKeyboardAction(event.code);
    if (byCode) return byCode;
  }
  return event.key ? resolveKeyboardAction(event.key) : null;
}

function resolveEventKeyId(event: KeyboardEventLike): string | null {
  const id = event.code || event.key;
  return id ? id : null;
}

/**
 * Latches key edges until a tick samples them. Sampling once per fixed tick is
 * what makes a tap of Shift produce `swapPressed` on exactly one InputFrame;
 * a key that is still down reports `jumpHeld` without re-firing `jumpPressed`.
 */
export class Keyboard {
  static readonly bindings = KEY_BINDINGS;
  static readonly resolve = resolveKeyboardAction;
  static create(target?: KeyboardTarget | null): Keyboard {
    return new Keyboard(target);
  }

  private readonly downKeys = new Set<string>();
  private readonly pressed = new Set<KeyboardAction>();
  private moveTap: MoveAxis | null = null;
  private target: KeyboardTarget | null = null;

  private readonly handleKeyDown = (event: Event): void => {
    const keyboardEvent = event as KeyboardEvent & KeyboardEventLike;
    const action = resolveEventAction(keyboardEvent);
    if (!action) return;
    keyboardEvent.preventDefault?.();

    // The repeat flag, not held state, separates holding a key from
    // pressing it again: a fresh dispatch after a missed keyup is still
    // a press, while OS auto-repeat of a held key never re-fires edges.
    if (!keyboardEvent.repeat) {
      this.pressed.add(action);
      if (action === 'left' || action === 'right') {
        this.moveTap = action === 'left' ? -1 : 1;
      }
    }
    const id = resolveEventKeyId(keyboardEvent);
    if (id) this.downKeys.add(id);
  };

  private readonly handleKeyUp = (event: Event): void => {
    const keyboardEvent = event as KeyboardEvent & KeyboardEventLike;
    const action = resolveEventAction(keyboardEvent);
    if (!action) return;
    keyboardEvent.preventDefault?.();

    const id = resolveEventKeyId(keyboardEvent);
    if (id) this.downKeys.delete(id);
  };

  private readonly handleBlur = (): void => {
    // A lost window never delivers keyup, so drop held state instead of
    // leaving the wisp running forever after an alt-tab.
    this.downKeys.clear();
  };

  constructor(target?: KeyboardTarget | null) {
    if (target !== undefined) {
      this.attach(target);
    } else if (typeof window !== 'undefined') {
      this.attach(window);
    }
  }

  attach(target: KeyboardTarget | null): this {
    this.detach();
    if (!target) return this;
    this.target = target;
    // Capture phase: key events dispatched straight on document or an
    // element without bubbling still pass through the window capture
    // phase, so synthetic and trusted presses alike are sampled once.
    target.addEventListener('keydown', this.handleKeyDown, true);
    target.addEventListener('keyup', this.handleKeyUp, true);
    target.addEventListener('blur', this.handleBlur);
    return this;
  }

  detach(): this {
    if (!this.target) return this;
    this.target.removeEventListener('keydown', this.handleKeyDown, true);
    this.target.removeEventListener('keyup', this.handleKeyUp, true);
    this.target.removeEventListener('blur', this.handleBlur);
    this.target = null;
    return this;
  }

  /** Alias for press, for event-style call sites. */
  keyDown(keyOrAction: string): this {
    return this.press(keyOrAction);
  }

  /** Alias for release, for event-style call sites. */
  keyUp(keyOrAction: string): this {
    return this.release(keyOrAction);
  }

  /** Inject a press without a DOM; accepts a key/code or an action name. */
  press(keyOrAction: string): this {
    const action = coerceKeyboardAction(keyOrAction);
    if (!action) return this;
    this.pressed.add(action);
    if (action === 'left' || action === 'right') {
      this.moveTap = action === 'left' ? -1 : 1;
    }
    this.downKeys.add(keyOrAction);
    return this;
  }

  /** Inject a release without a DOM. */
  release(keyOrAction: string): this {
    const action = coerceKeyboardAction(keyOrAction);
    if (!action) return this;
    const removed = this.downKeys.delete(keyOrAction);
    if (!removed) {
      // Also cover callers mixing an event key with its code spelling.
      for (const id of this.downKeys) {
        if (id === action || resolveKeyboardAction(id) === action) {
          this.downKeys.delete(id);
          break;
        }
      }
    }
    return this;
  }

  isDown(action: KeyboardAction): boolean {
    return this.isActionDown(action);
  }

  /** True when a press edge is waiting to be sampled. */
  isPressed(action: KeyboardAction): boolean {
    return this.pressed.has(action);
  }

  /** Consume one press edge; used for pause/restart which are shell actions. */
  consume(action: KeyboardAction): boolean {
    return this.pressed.delete(action);
  }

  takePausePressed(): boolean {
    return this.consume('pause');
  }

  takeRestartPressed(): boolean {
    return this.consume('restart');
  }

  /** Snapshot the held/pressed state for one simulation tick. */
  sample(): InputFrame {
    const left = this.isActionDown('left');
    const right = this.isActionDown('right');
    // A tap that opens and closes between ticks still counts as one tick of
    // intent, matching the one-tick jump/swap edge buffers.
    const move: MoveAxis =
      left === right ? (left ? 0 : (this.moveTap ?? 0)) : left ? -1 : 1;
    this.moveTap = null;
    return createInputFrame({
      move,
      jumpPressed: this.consume('jump'),
      jumpHeld: this.isActionDown('jump'),
      swapPressed: this.consume('swap'),
    });
  }

  /** Sample the InputFrame plus the shell-level pause/restart edges. */
  sampleAll(): KeyboardSample {
    const frame = this.sample();
    return {
      frame,
      pausePressed: this.takePausePressed(),
      restartPressed: this.takeRestartPressed(),
    };
  }

  /** Clear held keys and any unsampled edges. */
  reset(): this {
    this.downKeys.clear();
    this.pressed.clear();
    this.moveTap = null;
    return this;
  }

  private isActionDown(action: KeyboardAction): boolean {
    for (const id of this.downKeys) {
      if (id === action || resolveKeyboardAction(id) === action) return true;
    }
    return false;
  }
}

export function createKeyboard(target?: KeyboardTarget | null): Keyboard {
  return new Keyboard(target);
}

export function sampleKeyboard(keyboard: Keyboard): InputFrame {
  return keyboard.sample();
}

export const sampleInputFrame = sampleKeyboard;
export const KeyboardSampler = Keyboard;
export const KeyboardInput = Keyboard;
export const createKeyboardSampler = createKeyboard;
export const keyboardBindings = KEY_BINDINGS;
export const KEY_MAP = KEY_TO_ACTION;
export const keyToAction = resolveKeyboardAction;

export { createInputFrame, IDLE_INPUT_FRAME } from './InputFrame.ts';
export type { InputFrame, MoveAxis } from './InputFrame.ts';

export default Keyboard;
