import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyboard } from '../src/input/Keyboard.ts';
import { Game } from '../src/game/Game.ts';

test('a tap of ArrowRight is one move tick and a Shift tap is one swap tick', () => {
  const keyboard = createKeyboard(null);
  const game = new Game({ initialState: 'playing' });

  keyboard.press('ArrowRight');
  const moving = keyboard.sampleAll();
  assert.equal(moving.frame.move, 1);
  game.handleInput(moving.frame, moving);
  assert.equal(game.state, 'playing', 'movement alone stays on Playing');

  keyboard.release('ArrowRight');
  assert.equal(keyboard.sampleAll().frame.move, 0);

  keyboard.press('Shift');
  assert.equal(keyboard.sampleAll().frame.swapPressed, true);
  keyboard.release('Shift');
  assert.equal(
    keyboard.sampleAll().frame.swapPressed,
    false,
    'a Shift tap must not repeat on the next tick',
  );
});

test('Escape sampled while Playing pauses and R restarts on exactly one tick', () => {
  const keyboard = createKeyboard(null);
  const game = new Game({ initialState: 'playing' });

  keyboard.press('Escape');
  const pause = keyboard.sampleAll();
  assert.equal(pause.pausePressed, true);
  game.handleInput(pause.frame, pause);
  assert.equal(game.state, 'paused');
  assert.equal(game.previousState, 'playing');

  const idle = keyboard.sampleAll();
  assert.equal(idle.pausePressed, false, 'the pause edge is consumed by its tick');
  game.handleInput(idle.frame, idle);
  assert.equal(game.state, 'paused', 'a held Escape must not toggle twice');

  keyboard.press('KeyR');
  const restart = keyboard.sampleAll();
  assert.equal(restart.restartPressed, true);
  game.handleInput(restart.frame, restart);
  assert.equal(game.state, 'playing');
  assert.equal(
    keyboard.sampleAll().restartPressed,
    false,
    'restart is consumed by the tick that reads it',
  );
});
