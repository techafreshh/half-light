import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IDLE_INPUT_FRAME,
  INPUT_FRAME_FIELDS,
  InputFrame,
  createInputFrame,
  isInputFrame,
} from '../src/input/InputFrame.ts';
import {
  LEVEL_DEF_FIELDS,
  LevelDef as LevelDefContract,
  isLevelDef,
  type LevelDef,
} from '../src/levels/types.ts';
import {
  SIM_EVENT_TYPES,
  SimEvent,
  isSimEvent,
} from '../src/sim/events.ts';
import {
  PersistentState,
  RewindableState,
  SimState,
  createInitialSimState,
  type PersistentState as PersistentStateType,
  type RewindableState as RewindableStateType,
} from '../src/sim/types.ts';

test('InputFrame has the four per-tick fields and a neutral default', () => {
  assert.deepEqual(INPUT_FRAME_FIELDS, [
    'move',
    'jumpPressed',
    'jumpHeld',
    'swapPressed',
  ]);
  assert.deepEqual({ ...IDLE_INPUT_FRAME }, {
    move: 0,
    jumpPressed: false,
    jumpHeld: false,
    swapPressed: false,
  });
  assert.equal(isInputFrame(IDLE_INPUT_FRAME), true);
  assert.deepEqual(InputFrame.fields, INPUT_FRAME_FIELDS);
  assert.equal(InputFrame.is(IDLE_INPUT_FRAME), true);
  assert.deepEqual(createInputFrame({ move: 1, jumpPressed: true }), {
    move: 1,
    jumpPressed: true,
    jumpHeld: false,
    swapPressed: false,
  });
});

test('LevelDef exposes the frozen top-level contract', () => {
  assert.deepEqual(LEVEL_DEF_FIELDS, [
    'id',
    'name',
    'spawn',
    'goal',
    'solids',
    'movers',
    'crumbles',
    'enemies',
    'emitters',
    'sparks',
    'checkpoints',
  ]);

  const level: LevelDef = {
    id: 'level-01-swap',
    name: 'Swap',
    spawn: { x: 0, y: 0 },
    goal: { x: 10, y: 0 },
    solids: [],
    movers: [],
    crumbles: [],
    enemies: [],
    emitters: [],
    sparks: [],
    checkpoints: [],
  };
  assert.equal(isLevelDef(level), true);
  assert.deepEqual(LevelDefContract.fields, LEVEL_DEF_FIELDS);
  assert.equal(LevelDefContract.is(level), true);
  assert.equal(isLevelDef({ id: 'missing-fields' }), false);
});

test('SimEvent is the closed set the sim may emit', () => {
  assert.deepEqual(SIM_EVENT_TYPES, [
    'Jumped',
    'Landed',
    'SwappedDay',
    'SwappedNight',
    'Died',
    'SparkCollected',
    'DoorOpened',
    'Checkpoint',
    'GoalReached',
    'ChaserCaught',
    'ChaserEscaped',
  ]);
  assert.equal(isSimEvent('SwappedNight'), true);
  assert.equal(SimEvent.is('Died'), true);
  assert.deepEqual(SimEvent.types, SIM_EVENT_TYPES);
  assert.equal(isSimEvent('Exploded'), false);
});

test('rewindable and persistent state stay separate by type', () => {
  const state = createInitialSimState();
  const world: RewindableStateType = state.world;
  const persistent: PersistentStateType = state.persistent;

  assert.deepEqual(SimState.fields, [
    'tick',
    'mode',
    'status',
    'world',
    'persistent',
  ]);
  assert.deepEqual(RewindableState.fields, [
    'movers',
    'crumbles',
    'enemies',
    'projectiles',
  ]);
  assert.deepEqual(PersistentState.fields, [
    'player',
    'chaser',
    'collectedSparks',
    'openedDoors',
    'activatedCheckpoints',
    'deaths',
    'timerTicks',
  ]);

  assert.deepEqual(world, {
    movers: [],
    crumbles: [],
    enemies: [],
    projectiles: [],
  });
  assert.equal(persistent.player.x, 0);
  assert.equal(persistent.chaser, null);
  assert.equal(persistent.deaths, 0);
  assert.equal(state.tick, 0);
  assert.equal(state.mode, 'day');
  assert.equal('player' in world, false);
});
