import test from 'node:test';
import assert from 'node:assert/strict';
import SaveStore, {
  DEFAULT_PROGRESS,
  GHOST_KEY_PREFIX,
  SAVE_KEYS,
  SAVE_PREFIX,
  createMemoryStorage,
  createSaveStore,
  ghostKey,
  loadSave,
} from '../src/storage/SaveStore.ts';

test('clean storage loads unlockedTo 1 without throwing', () => {
  const store = new SaveStore(createMemoryStorage());
  const save = store.load();
  assert.equal(save.unlockedTo, 1);
  assert.equal(save.progress.unlockedTo, 1);
  assert.deepEqual(save.progress.completed, []);
  assert.deepEqual(save.sparks, {});
  assert.deepEqual(save.best, {});
  assert.equal(save.settings.assist, false);
});

test('a store without browser localStorage still returns defaults', () => {
  const store = createSaveStore();
  assert.doesNotThrow(() => store.load());
  assert.equal(store.loadProgress().unlockedTo, 1);
});

test('keys are versioned with the hl:v1 prefix', () => {
  assert.equal(SAVE_PREFIX, 'hl:v1:');
  assert.equal(SAVE_KEYS.progress, 'hl:v1:progress');
  assert.equal(SAVE_KEYS.sparks, 'hl:v1:sparks');
  assert.equal(SAVE_KEYS.best, 'hl:v1:best');
  assert.equal(SAVE_KEYS.settings, 'hl:v1:settings');
  assert.equal(GHOST_KEY_PREFIX, 'hl:v1:ghost:');
  assert.equal(ghostKey('level-01-swap'), 'hl:v1:ghost:level-01-swap');
  assert.equal(DEFAULT_PROGRESS.unlockedTo, 1);
});

test('progress, sparks, best, settings and ghost values round-trip', () => {
  const storage = createMemoryStorage();
  const store = new SaveStore(storage);

  assert.equal(
    store.saveProgress({ unlockedTo: 3, completed: ['level-01', 'level-02'] }),
    true,
  );
  assert.equal(store.saveSparks({ 'level-01': 5 }), true);
  assert.equal(
    store.saveBest({ 'level-01': { timeMs: 42180, deaths: 4, assist: false } }),
    true,
  );
  assert.equal(store.saveSettings({ assist: true, volume: 0.5 }), true);
  assert.equal(
    store.saveGhost('level-01', { timeMs: 42180, frames: [1.25, 2.5] }),
    true,
  );

  assert.deepEqual(store.loadProgress(), {
    unlockedTo: 3,
    completed: ['level-01', 'level-02'],
  });
  assert.deepEqual(store.loadSparks(), { 'level-01': 5 });
  assert.deepEqual(store.loadBest(), {
    'level-01': { timeMs: 42180, deaths: 4, assist: false },
  });
  assert.equal(store.loadSettings().assist, true);
  assert.equal(store.loadSettings().volume, 0.5);
  assert.deepEqual(store.loadGhost('level-01'), {
    levelId: 'level-01',
    timeMs: 42180,
    assist: false,
    frames: [1.25, 2.5],
  });
});

test('corrupt or out-of-range values fall back to safe defaults', () => {
  const storage = createMemoryStorage();
  storage.setItem(SAVE_KEYS.progress, '{not json');
  const store = new SaveStore(storage);
  assert.equal(store.loadProgress().unlockedTo, 1);

  storage.setItem(
    SAVE_KEYS.progress,
    JSON.stringify({ unlockedTo: -4, completed: ['level-01', 7] }),
  );
  assert.deepEqual(store.loadProgress(), {
    unlockedTo: 1,
    completed: ['level-01'],
  });

  storage.setItem(
    SAVE_KEYS.sparks,
    JSON.stringify({ 'level-01': 99, 'level-02': -1 }),
  );
  assert.deepEqual(store.loadSparks(), { 'level-01': 7 });

  storage.setItem(
    SAVE_KEYS.settings,
    JSON.stringify({ assist: 'yes', volume: 4 }),
  );
  const settings = store.loadSettings();
  assert.equal(settings.assist, false);
  assert.equal(settings.volume, 1);
});

test('generic save writes the provided slices', () => {
  const store = new SaveStore(createMemoryStorage());
  assert.equal(
    store.save({
      progress: { unlockedTo: 2, completed: ['level-01'] },
      settings: { assist: true, volume: 0.25 },
    }),
    true,
  );
  assert.equal(store.loadProgress().unlockedTo, 2);
  assert.equal(store.loadSettings().volume, 0.25);
  assert.equal(store.loadSettings().assist, true);
});

test('progress falls back to whole-save keys and numeric shorthand', () => {
  const storage = createMemoryStorage();
  const store = new SaveStore(storage);
  storage.setItem('hl:v1:save', JSON.stringify({ unlockedTo: 4 }));
  assert.equal(store.loadProgress().unlockedTo, 4);

  storage.setItem(SAVE_KEYS.progress, JSON.stringify('3'));
  assert.deepEqual(store.loadProgress(), { unlockedTo: 3, completed: [] });
});

test('slices nested in a whole-save record load when canonical keys are absent', () => {
  const storage = createMemoryStorage();
  const store = new SaveStore(storage);
  storage.setItem(
    'hl:v1:save',
    JSON.stringify({
      progress: { unlockedTo: 3, completed: ['level-01-swap'] },
      sparks: { 'level-01-swap': 1 },
      best: { 'level-01-swap': { timeMs: 42180, deaths: 4, assist: true } },
      settings: { assist: true, ghost: false },
    }),
  );
  assert.deepEqual(store.loadProgress(), {
    unlockedTo: 3,
    completed: ['level-01-swap'],
  });
  assert.deepEqual(store.loadSparks(), { 'level-01-swap': 1 });
  assert.deepEqual(store.loadBest(), {
    'level-01-swap': { timeMs: 42180, deaths: 4, assist: true },
  });
  assert.equal(store.loadSettings().assist, true);
  assert.equal(store.loadSettings().ghost, false);

  // Canonical keys win over the nested copies.
  storage.setItem(SAVE_KEYS.sparks, JSON.stringify({ 'level-02-momentum': 3 }));
  assert.deepEqual(store.loadSparks(), { 'level-02-momentum': 3 });

  // A flat whole-save record is progress only, never spark/best data.
  store.clearAll();
  storage.setItem('hl:v1:state', JSON.stringify({ unlockedTo: 5 }));
  assert.equal(store.loadProgress().unlockedTo, 5);
  assert.deepEqual(store.loadSparks(), {});
  assert.deepEqual(store.loadBest(), {});
});

test('a store binds to localStorage installed after construction', () => {
  const stub = createMemoryStorage();
  stub.setItem(
    SAVE_KEYS.progress,
    JSON.stringify({ unlockedTo: 7, completed: ['level-01'] }),
  );
  const store = new SaveStore();
  const globalRecord = globalThis as Record<string, unknown>;
  const hadLocalStorage = 'localStorage' in globalRecord;
  const previous = globalRecord.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    value: stub,
    configurable: true,
  });
  try {
    assert.equal(store.loadProgress().unlockedTo, 7);
    assert.equal(loadSave().unlockedTo, 7);
    assert.equal(store.isPersistent, true);
  } finally {
    if (hadLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', {
        value: previous,
        configurable: true,
      });
    } else {
      delete globalRecord.localStorage;
    }
  }
});

test('clearAll removes every versioned key', () => {
  const storage = createMemoryStorage();
  const store = new SaveStore(storage);
  storage.setItem('unrelated', 'keep');
  store.saveProgress({ unlockedTo: 2, completed: ['level-01'] });
  store.saveGhost('level-02', { timeMs: 1000, frames: [] });
  store.clearAll();
  assert.deepEqual(store.loadProgress(), { unlockedTo: 1, completed: [] });
  assert.equal(store.loadGhost('level-02'), null);
  assert.equal(storage.getItem('unrelated'), 'keep');
});
