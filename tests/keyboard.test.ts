import test from 'node:test';
import assert from 'node:assert/strict';
import Keyboard, {
  KEY_BINDINGS,
  KEYBOARD_ACTIONS,
  KeyboardSampler,
  createKeyboard,
  isKeyboardAction,
  resolveKeyboardAction,
  type KeyboardTarget,
} from '../src/input/Keyboard.ts';
import { createInputFrame } from '../src/input/InputFrame.ts';

class FakeTarget implements KeyboardTarget {
  readonly listeners = new Map<string, Set<(event: Event) => void>>();
  readonly registrations: Array<{ type: string; capture: boolean }> = [];

  addEventListener(
    type: 'keydown' | 'keyup' | 'blur',
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ): void {
    const capture =
      options === true ||
      (typeof options === 'object' && options !== null && options.capture === true);
    this.registrations.push({ type, capture });
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(
    type: 'keydown' | 'keyup' | 'blur',
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ): void {
    void options;
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: 'keydown' | 'keyup' | 'blur', event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event as Event);
    }
  }
}

test('every documented key maps to its game action', () => {
  assert.equal(resolveKeyboardAction('ArrowLeft'), 'left');
  assert.equal(resolveKeyboardAction('ArrowRight'), 'right');
  assert.equal(resolveKeyboardAction('KeyA'), 'left');
  assert.equal(resolveKeyboardAction('a'), 'left');
  assert.equal(resolveKeyboardAction('KeyD'), 'right');
  assert.equal(resolveKeyboardAction('d'), 'right');
  assert.equal(resolveKeyboardAction('Space'), 'jump');
  assert.equal(resolveKeyboardAction(' '), 'jump');
  assert.equal(resolveKeyboardAction('ArrowUp'), 'jump');
  assert.equal(resolveKeyboardAction('Shift'), 'swap');
  assert.equal(resolveKeyboardAction('ShiftLeft'), 'swap');
  assert.equal(resolveKeyboardAction('ShiftRight'), 'swap');
  assert.equal(resolveKeyboardAction('KeyX'), 'swap');
  assert.equal(resolveKeyboardAction('x'), 'swap');
  assert.equal(resolveKeyboardAction('Escape'), 'pause');
  assert.equal(resolveKeyboardAction('KeyR'), 'restart');
  assert.equal(resolveKeyboardAction('KeyQ'), null);
  assert.equal(resolveKeyboardAction('toString'), null);
  assert.equal(resolveKeyboardAction('constructor'), null);
  assert.deepEqual(KEY_BINDINGS.left, ['ArrowLeft', 'KeyA', 'a', 'A']);
});

test('the action list is the canonical six action names', () => {
  assert.deepEqual(KEYBOARD_ACTIONS, [
    'left',
    'right',
    'jump',
    'swap',
    'pause',
    'restart',
  ]);
  assert.deepEqual(
    Object.keys(KEY_BINDINGS),
    [...KEYBOARD_ACTIONS],
    'every action has bindings and no binding is untyped',
  );
});

test('isKeyboardAction accepts only action names, never key spellings', () => {
  for (const action of KEYBOARD_ACTIONS) {
    assert.equal(isKeyboardAction(action), true, `${action} is an action name`);
  }
  for (const [action, keys] of Object.entries(KEY_BINDINGS)) {
    for (const key of keys) {
      assert.equal(resolveKeyboardAction(key), action);
      assert.equal(
        isKeyboardAction(key),
        false,
        `${key} is a key spelling for ${action}, not an action name`,
      );
    }
  }
  for (const value of [
    '',
    'Left',
    'left ',
    'toString',
    'constructor',
    'KeyQ',
    'ArrowDown',
  ]) {
    assert.equal(
      isKeyboardAction(value),
      false,
      `${JSON.stringify(value)} is not an action name`,
    );
  }
  for (const value of [42, null, undefined, {}, ['left']]) {
    assert.equal(
      isKeyboardAction(value),
      false,
      `${String(value)} is not an action name`,
    );
  }
});

test('a key spelling cannot stand in for an action edge', () => {
  const keyboard = createKeyboard(null);
  keyboard.press('ArrowRight');
  // A caller trusting the old predicate would consume 'ArrowRight' from the
  // action-keyed set and miss the edge that press('ArrowRight') latched.
  assert.equal(isKeyboardAction('ArrowRight'), false);
  assert.equal(keyboard.isPressed('right'), true);
  assert.equal(keyboard.consume('right'), true);
});

test('ArrowRight samples move 1 and A/D sample -1/1', () => {
  const keyboard = createKeyboard(null);
  keyboard.press('ArrowRight');
  assert.deepEqual(keyboard.sample(), createInputFrame({ move: 1 }));

  keyboard.release('ArrowRight');
  keyboard.press('KeyA');
  assert.deepEqual(keyboard.sample(), createInputFrame({ move: -1 }));

  keyboard.press('KeyD');
  assert.equal(keyboard.sample().move, 0, 'opposing directions cancel');

  keyboard.reset();
  keyboard.press('a');
  assert.equal(keyboard.sample().move, -1);
  keyboard.release('a');
  keyboard.press('d');
  assert.equal(keyboard.sample().move, 1);
});

test('Shift and X set swapPressed for exactly one tick', () => {
  const keyboard = createKeyboard(null);
  keyboard.press('ShiftLeft');

  const first = keyboard.sample();
  assert.equal(first.swapPressed, true);
  assert.equal(keyboard.sample().swapPressed, false, 'held swap must not repeat');
  keyboard.release('ShiftLeft');

  const second = keyboard.sample();
  assert.equal(second.swapPressed, false);

  keyboard.press('KeyX');
  assert.equal(keyboard.sample().swapPressed, true);
  assert.equal(keyboard.sample().swapPressed, false);
});

test('action names are accepted by the injection helpers', () => {
  const keyboard = createKeyboard(null);
  keyboard.press('right');
  assert.equal(keyboard.sample().move, 1);
  keyboard.release('right');

  keyboard.press('swap');
  assert.equal(keyboard.sample().swapPressed, true);
  assert.equal(keyboard.sample().swapPressed, false);
});

test('a quick tap still reports its intent on the next sample', () => {
  const keyboard = createKeyboard(null);
  keyboard.press('Space');
  keyboard.release('Space');
  let frame = keyboard.sample();
  assert.equal(frame.jumpPressed, true);
  assert.equal(frame.jumpHeld, false);
  assert.equal(keyboard.sample().jumpPressed, false);

  keyboard.press('ArrowRight');
  keyboard.release('ArrowRight');
  frame = keyboard.sample();
  assert.equal(frame.move, 1, 'a tap between ticks still yields one move tick');
  assert.equal(keyboard.sample().move, 0);
});

test('jump reports pressed once and held while the key stays down', () => {
  const keyboard = createKeyboard(null);
  keyboard.press('ArrowUp');
  assert.deepEqual(keyboard.sample(), {
    move: 0,
    jumpPressed: true,
    jumpHeld: true,
    swapPressed: false,
  });
  const held = keyboard.sample();
  assert.equal(held.jumpPressed, false);
  assert.equal(held.jumpHeld, true);
  keyboard.release('ArrowUp');
  assert.equal(keyboard.sample().jumpHeld, false);
});

test('releasing one of two keys for the same action keeps it held', () => {
  const keyboard = createKeyboard(null);
  keyboard.press('Space');
  keyboard.press('ArrowUp');
  keyboard.release('Space');
  const frame = keyboard.sample();
  assert.equal(frame.jumpHeld, true);
  assert.equal(frame.jumpPressed, true);
  keyboard.release('ArrowUp');
  assert.equal(keyboard.sample().jumpHeld, false);
});

test('keyboard events are sampled, repeats do not re-fire, blur clears held', () => {
  const target = new FakeTarget();
  const keyboard = new Keyboard(target);
  assert.equal(KeyboardSampler, Keyboard);
  assert.equal(Keyboard.bindings, KEY_BINDINGS);

  const prevented: string[] = [];
  const event = (code: string, key: string, repeat = false) => ({
    code,
    key,
    repeat,
    preventDefault: () => prevented.push(code),
  });

  target.emit('keydown', event('ArrowRight', 'ArrowRight'));
  target.emit('keydown', event('ShiftLeft', 'Shift'));
  let frame = keyboard.sample();
  assert.equal(frame.move, 1);
  assert.equal(frame.swapPressed, true);

  target.emit('keydown', event('ShiftLeft', 'Shift', true));
  frame = keyboard.sample();
  assert.equal(frame.move, 1);
  assert.equal(frame.swapPressed, false, 'repeat while held must not re-fire');

  target.emit('blur');
  frame = keyboard.sample();
  assert.equal(frame.move, 0);
  assert.equal(frame.jumpHeld, false);
  assert.ok(prevented.includes('ArrowRight'));
});

test('pause and restart edges stay latched until consumed', () => {
  const keyboard = createKeyboard(null);
  keyboard.press('Escape');
  assert.equal(keyboard.isPressed('pause'), true);
  assert.equal(keyboard.takePausePressed(), true);
  assert.equal(keyboard.takePausePressed(), false);

  keyboard.press('KeyR');
  const sample = keyboard.sampleAll();
  assert.equal(sample.restartPressed, true);
  assert.equal(sample.pausePressed, false);
  assert.equal(keyboard.sampleAll().restartPressed, false);
});

test('key listeners are registered in the capture phase', () => {
  // Capture at the window is what lets a key event dispatched directly on
  // document or an element (with or without bubbling) reach the sampler.
  const target = new FakeTarget();
  const keyboard = createKeyboard(target);
  assert.deepEqual(
    target.registrations.filter((entry) => entry.type === 'keydown'),
    [{ type: 'keydown', capture: true }],
  );
  assert.deepEqual(
    target.registrations.filter((entry) => entry.type === 'keyup'),
    [{ type: 'keyup', capture: true }],
  );
  keyboard.detach();
});

test('a fresh keydown re-fires even when no keyup arrived, repeats do not', () => {
  const target = new FakeTarget();
  const keyboard = new Keyboard(target);
  const escape = (repeat = false) => ({ code: 'Escape', key: 'Escape', repeat });

  target.emit('keydown', escape());
  assert.equal(keyboard.takePausePressed(), true);
  // Auto-repeat of the still-held key is not a new press.
  target.emit('keydown', escape(true));
  assert.equal(keyboard.takePausePressed(), false);
  // A fresh dispatch (e.g. a synthetic keydown with no preceding keyup)
  // counts as a new press instead of being swallowed as held state.
  target.emit('keydown', escape());
  assert.equal(keyboard.takePausePressed(), true);

  // The injection helper follows the same press-is-an-edge rule.
  keyboard.press('Shift');
  assert.equal(keyboard.sample().swapPressed, true);
  keyboard.press('Shift');
  assert.equal(keyboard.sample().swapPressed, true);
  keyboard.release('Shift');
  assert.equal(keyboard.sample().swapPressed, false);
});

test('detaching a target stops sampling real events', () => {
  const target = new FakeTarget();
  const keyboard = createKeyboard(target);
  keyboard.detach();
  target.emit('keydown', { code: 'ArrowLeft', key: 'ArrowLeft' });
  assert.equal(keyboard.sample().move, 0);
});
