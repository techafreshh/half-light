import test from 'node:test';
import assert from 'node:assert/strict';
import Game, {
  GAME_STATE_LABELS,
  GAME_STATES,
  GAME_TRANSITIONS,
  GameState,
  canTransition,
  createGame,
  isGameState,
} from '../src/game/Game.ts';
import { LEVEL_COUNT } from '../src/levels/index.ts';
import { createInputFrame } from '../src/input/InputFrame.ts';

test('the shell starts on Title and exposes every screen', () => {
  const game = new Game();
  assert.equal(game.state, 'title');
  assert.equal(game.previousState, null);
  assert.deepEqual(GAME_STATES, [
    'title',
    'grid',
    'playing',
    'paused',
    'complete',
    'epilogue',
  ]);
  assert.deepEqual(GameState.states, GAME_STATES);
  assert.deepEqual(GameState.transitions, GAME_TRANSITIONS);
  assert.equal(GameState.initial, 'title');
  assert.equal(GameState.labels.paused, 'Paused');
  assert.equal(GAME_STATE_LABELS.complete, 'Complete');
  assert.equal(isGameState('playing'), true);
  assert.equal(isGameState('gameover'), false);
  assert.equal(Game.canTransition('title', 'playing'), true);
  assert.equal(canTransition('title', 'paused'), false);
});

test('Title to Grid to Playing follows the declarative transition graph', () => {
  const game = new Game();
  assert.equal(game.openGrid(), true);
  assert.equal(game.state, 'grid');
  assert.equal(game.startLevel(3), true);
  assert.equal(game.state, 'playing');
  assert.equal(game.levelIndex, 3);
  assert.equal(game.previousState, 'grid');

  assert.equal(game.transition('epilogue'), false, 'Playing cannot jump to Epilogue');
  assert.equal(game.state, 'playing');
});

test('Esc pauses Playing and Resume returns to Playing', () => {
  const game = new Game({ initialState: 'playing' });
  assert.equal(game.pause(), true);
  assert.equal(game.state, 'paused');
  assert.equal(game.resume(), true);
  assert.equal(game.state, 'playing');
  assert.equal(game.togglePause(), true);
  assert.equal(game.state, 'paused');
  assert.equal(game.togglePause(), true);
  assert.equal(game.state, 'playing');
});

test('keyboard pause and restart edges drive the shell state machine', () => {
  const game = new Game({ initialState: 'playing', levelIndex: 4 });
  const frame = createInputFrame({ move: 1 });

  assert.equal(game.handleInput(frame, { pausePressed: true }), 'paused');
  assert.equal(game.handleInput(frame, { pausePressed: true }), 'playing');
  assert.equal(game.handleInput(frame, { pausePressed: true }), 'paused');

  assert.equal(game.handleInput(frame, { restartPressed: true }), 'playing');
  assert.equal(game.levelIndex, 4, 'restart keeps the current level');

  game.transition('grid');
  assert.equal(game.handleInput(frame, { restartPressed: true }), 'grid');

  game.start(4);
  game.completeLevel();
  assert.equal(
    game.handleInput(frame, { restartPressed: true }),
    'playing',
    'R on the complete card replays the level',
  );
});

test('restart returns from Paused and stays Playing when already playing', () => {
  const game = new Game({ initialState: 'paused', levelIndex: 2 });
  let notifications = 0;
  game.subscribe(() => {
    notifications += 1;
  });

  assert.equal(game.restart(), true);
  assert.equal(game.state, 'playing');
  assert.equal(game.levelIndex, 2);
  assert.equal(notifications, 1);

  assert.equal(game.restart(), true, 'replaying a playing level still notifies');
  assert.equal(notifications, 2);
});

test('Next on an early level advances instead of skipping to the epilogue', () => {
  const game = new Game({
    initialState: 'complete',
    levelIndex: 0,
    levelCount: 3,
  });
  assert.equal(game.hasNextLevel, true);
  assert.equal(game.next(), true);
  assert.equal(game.state, 'playing');
  assert.equal(game.levelIndex, 1);
  assert.equal(game.previousState, 'complete');

  assert.equal(game.completeLevel(), true);
  assert.equal(game.next(), true);
  assert.equal(game.state, 'playing');
  assert.equal(game.levelIndex, 2);
  assert.equal(game.hasNextLevel, false);

  assert.equal(game.completeLevel(), true);
  assert.equal(game.next(), true);
  assert.equal(game.state, 'epilogue');
  assert.equal(game.levelIndex, 2);
  assert.equal(game.previousState, 'complete');
  assert.equal(game.transition('complete'), false);
});

test('the finale lands on Epilogue and Epilogue can replay or return', () => {
  const game = new Game({
    initialState: 'complete',
    levelIndex: LEVEL_COUNT - 1,
  });
  assert.equal(game.levelCount, LEVEL_COUNT);
  assert.equal(game.hasNextLevel, false);
  assert.equal(game.next(), true);
  assert.equal(game.state, 'epilogue');
  assert.equal(game.previousState, 'complete');
  assert.equal(game.transition('complete'), false);
  assert.equal(game.start(0), true);
  assert.equal(game.state, 'playing');
});

test('levelCount defaults to the ordered registry and never drops below one', () => {
  assert.equal(new Game().levelCount, LEVEL_COUNT);
  assert.equal(new Game({ levelCount: 0 }).levelCount, 1);
  assert.equal(new Game({ levelCount: -4 }).levelCount, 1);
  assert.equal(new Game({ levelCount: 3 }).levelCount, 3);
});

test('invalid transitions and actions are rejected without changing state', () => {
  const game = new Game();
  assert.equal(game.pause(), false);
  assert.equal(game.resume(), false);
  assert.equal(game.next(), false);
  assert.equal(game.completeLevel(), false);
  assert.equal(game.transition('not-a-screen' as never), false);
  assert.equal(game.state, 'title');
  assert.equal(game.dispatch('unknown'), false);
  assert.equal(game.state, 'title');

  const playing = new Game({
    initialState: 'playing',
    levelIndex: 2,
    levelCount: 4,
  });
  assert.equal(playing.next(), false, 'Next only advances the completion card');
  assert.equal(playing.state, 'playing');
  assert.equal(playing.levelIndex, 2);
});

test('dispatch maps UI actions onto the same transitions', () => {
  const game = new Game();
  assert.equal(game.dispatch('grid'), true);
  assert.equal(game.dispatch('start'), true);
  assert.equal(game.state, 'playing');
  assert.equal(game.dispatch('pause'), true);
  assert.equal(game.dispatch('restart'), true);
  assert.equal(game.state, 'playing');
  assert.equal(game.dispatch('complete'), true);
  assert.equal(game.dispatch('epilogue'), true);
  assert.equal(game.state, 'epilogue');
  assert.equal(game.dispatch('title'), true);
  assert.equal(game.state, 'title');
  assert.equal(createGame().state, 'title');
});

test('subscribers and the onChange option both observe state changes', () => {
  const seen: Array<[string, string | null]> = [];
  const game = new Game({
    onChange: (state, previous) => seen.push([state, previous]),
  });
  const unsubscribe = game.subscribe((state, previous, snapshot) => {
    seen.push([`sub:${state}`, previous]);
    assert.equal(snapshot.state, state);
    assert.equal(snapshot.levelIndex, state === 'playing' ? 1 : 0);
  });

  game.openGrid();
  game.start(1);
  unsubscribe();
  game.pause();
  assert.deepEqual(seen, [
    ['grid', 'title'],
    ['sub:grid', 'title'],
    ['playing', 'grid'],
    ['sub:playing', 'grid'],
    ['paused', 'playing'],
  ]);
  assert.equal(game.snapshot().previousState, 'playing');
});

test('the change listener sees the incremented level when Next advances', () => {
  const seen: Array<[GameState, number]> = [];
  const game = new Game({
    initialState: 'complete',
    levelIndex: 0,
    levelCount: 2,
    onChange: (state, _previous, snapshot) => {
      seen.push([state, snapshot.levelIndex]);
    },
  });
  assert.equal(game.next(), true);
  assert.deepEqual(seen, [['playing', 1]]);
});

test("dispatch('next') shares the Next level progression", () => {
  const game = new Game({ levelCount: 2 });
  assert.equal(game.start(0), true);
  assert.equal(game.dispatch('complete'), true);
  assert.equal(game.dispatch('next'), true);
  assert.equal(game.state, 'playing');
  assert.equal(game.levelIndex, 1);

  assert.equal(game.dispatch('complete'), true);
  assert.equal(game.dispatch('next'), true);
  assert.equal(game.state, 'epilogue');
});
