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
  loadProgress,
  loadSave,
  type SaveData,
  type SettingsPatch,
  type StorageLike,
} from '../src/storage/SaveStore.ts';
import { buildLevelGridTiles } from '../src/ui/LevelGrid.ts';

function storageUsage(storage: StorageLike): number {
  let total = 0;
  const length = storage.length ?? 0;
  for (let index = 0; index < length; index += 1) {
    const key = storage.key?.(index) ?? null;
    if (key === null) continue;
    total += key.length + (storage.getItem(key)?.length ?? 0);
  }
  return total;
}

/** A StorageLike that starts full once `limit` is lowered past its contents. */
function createQuotaStorage(reverseKeys = false): StorageLike & { limit: number } {
  const inner = createMemoryStorage();
  return {
    limit: Number.POSITIVE_INFINITY,
    get length(): number {
      return inner.length ?? 0;
    },
    getItem(key: string): string | null {
      return inner.getItem(key);
    },
    removeItem(key: string): void {
      inner.removeItem(key);
    },
    key(index: number): string | null {
      const length = inner.length ?? 0;
      return inner.key?.(reverseKeys ? length - 1 - index : index) ?? null;
    },
    setItem(key: string, value: string): void {
      const previous = inner.getItem(key);
      const used =
        storageUsage(inner) -
        (previous === null ? 0 : key.length + previous.length);
      if (used + key.length + value.length > this.limit) {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      inner.setItem(key, value);
    },
  };
}

function withDeniedLocalStorage(
  run: () => void,
  denial: 'access' | 'read' = 'access',
): void {
  const globalRecord = globalThis as Record<string, unknown>;
  const hadLocalStorage = 'localStorage' in globalRecord;
  const previous = globalRecord.localStorage;
  const deny = (): never => {
    throw new DOMException('localStorage denied', 'SecurityError');
  };
  const deniedStorage: StorageLike = {
    get length(): number {
      return deny();
    },
    getItem: deny,
    setItem: deny,
    removeItem: deny,
    key: deny,
  };
  if (denial === 'read') {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: deniedStorage,
    });
  } else {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('localStorage denied', 'SecurityError');
      },
    });
  }
  try {
    // Start and end on an empty shared bucket through the public API.
    new SaveStore().clearAll();
    run();
  } finally {
    new SaveStore().clearAll();
    if (hadLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', {
        value: previous,
        configurable: true,
      });
    } else {
      delete globalRecord.localStorage;
    }
  }
}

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

test('an explicit-undefined settings patch keeps the stored value', () => {
  const storage = createMemoryStorage();
  const store = new SaveStore(storage);
  store.saveSettings({
    assist: true,
    ghost: false,
    postFx: false,
    muted: true,
    volume: 0.5,
  });

  const expected = {
    assist: true,
    ghost: false,
    postFx: false,
    muted: true,
    volume: 0.5,
  };
  assert.equal(store.saveSettings({ volume: undefined }), true);
  assert.deepEqual(store.loadSettings(), expected);

  // The resolved value must be what actually landed in storage, not just
  // what the reader coerces back to.
  const persisted = JSON.parse(
    storage.getItem(SAVE_KEYS.settings) ?? '{}',
  ) as { assist?: boolean; volume?: number };
  assert.equal(persisted.volume, 0.5);
  assert.equal(persisted.assist, true);
});

test('every settings key survives an explicit-undefined patch', () => {
  const storage = createMemoryStorage();
  const store = new SaveStore(storage);
  const expected = {
    assist: true,
    ghost: false,
    postFx: false,
    muted: true,
    volume: 0.5,
  };
  store.saveSettings(expected);

  const patches: SettingsPatch[] = [
    { assist: undefined },
    { ghost: undefined },
    { postFx: undefined },
    { muted: undefined },
    { volume: undefined },
  ];
  for (const patch of patches) {
    store.saveSettings(patch);
    assert.deepEqual(store.loadSettings(), expected);
  }
});

test('a mixed settings patch applies defined keys and leaves undefined ones alone', () => {
  const storage = createMemoryStorage();
  const store = new SaveStore(storage);
  store.saveSettings({ assist: true, muted: true, volume: 0.5 });

  // The motivating caller shape: a patch built from an optional value.
  const optionalVolume: number | undefined = undefined;
  assert.equal(
    store.saveSettings({ volume: optionalVolume, muted: false }),
    true,
  );
  assert.deepEqual(store.loadSettings(), {
    assist: true,
    ghost: true,
    postFx: true,
    muted: false,
    volume: 0.5,
  });

  assert.equal(store.save({ settings: { volume: undefined } }), true);
  assert.equal(store.loadSettings().volume, 0.5);

  const beforeEmptyPatch = store.loadSettings();
  assert.equal(store.saveSettings({}), true);
  assert.deepEqual(store.loadSettings(), beforeEmptyPatch);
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

test('corrupt hl:v1:progress "{{{" boots at defaults without throwing', () => {
  const storage = createMemoryStorage();
  storage.setItem(SAVE_KEYS.progress, '{{{');
  const store = new SaveStore(storage);

  let save: SaveData | undefined;
  assert.doesNotThrow(() => {
    save = store.load();
  });
  assert.ok(save);
  assert.equal(save.unlockedTo, 1);
  assert.deepEqual(save.progress, { unlockedTo: 1, completed: [] });
  assert.deepEqual(save.best, {});
  assert.deepEqual(save.sparks, {});
  assert.equal(save.settings.assist, false);
  assert.equal(store.loadProgress().unlockedTo, 1);
});

test('a stored Level 2 completion reloads into grid best, sparks and deaths', () => {
  const storage = createMemoryStorage();
  const first = new SaveStore(storage);
  assert.equal(
    first.saveProgress({
      unlockedTo: 3,
      completed: ['level-01-swap', 'level-02-momentum'],
    }),
    true,
  );
  assert.equal(first.saveSparks({ 'level-02-momentum': 0b011 }), true);
  assert.equal(
    first.saveBest({
      'level-02-momentum': { timeMs: 42180, deaths: 2, assist: false },
    }),
    true,
  );

  const reloaded = new SaveStore(storage);
  const tile = buildLevelGridTiles(reloaded.load())[1];
  assert.equal(tile.id, 'level-02-momentum');
  assert.equal(tile.locked, false);
  assert.equal(tile.meta, 'Completed');
  assert.equal(tile.bestTimeMs, 42180);
  assert.equal(tile.bestTimeLabel, 'Best 0:42.18');
  assert.equal(tile.sparksLabel, 'Sparks 2/3');
  assert.equal(tile.deaths, 2);
  assert.equal(tile.deathsLabel, 'Deaths 2');
});

test('quota fallback drops the oldest ghost and completes the ghost save', () => {
  // Chrome enumerates Storage keys out of insertion order; save stamps keep
  // "oldest" deterministic regardless of what key(i) returns.
  const storage = createQuotaStorage(true);
  const store = new SaveStore(storage);
  store.saveProgress({ unlockedTo: 3, completed: ['level-01-swap'] });
  assert.equal(
    store.saveGhost('level-01-swap', { timeMs: 1000, frames: [0, 0] }),
    true,
  );
  assert.equal(
    store.saveGhost('level-02-momentum', { timeMs: 2000, frames: [1, 1] }),
    true,
  );

  const newest = { timeMs: 3000, frames: [2, 2] };
  const newestKey = ghostKey('level-03-elevator');
  const payload = JSON.stringify({
    timeMs: newest.timeMs,
    frames: newest.frames,
    levelId: 'level-03-elevator',
    savedAt: Date.now(),
  });
  // Leave one byte less than the new ghost needs: only an eviction makes room.
  storage.limit = storageUsage(storage) + newestKey.length + payload.length - 1;

  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]): void => {
    warnings.push(args.map(String).join(' '));
  };
  try {
    assert.equal(store.saveGhost('level-03-elevator', newest), true);
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(storage.getItem(ghostKey('level-01-swap')), null);
  assert.notEqual(storage.getItem(ghostKey('level-02-momentum')), null);
  assert.deepEqual(store.loadGhost('level-03-elevator'), {
    levelId: 'level-03-elevator',
    timeMs: 3000,
    assist: false,
    frames: [2, 2],
  });
  assert.equal(store.loadProgress().unlockedTo, 3);
  assert.ok(
    warnings.some((warning) => warning.includes(ghostKey('level-01-swap'))),
    'the dropped ghost is flagged to the console',
  );
});

test('quota fallback also frees ghost space for non-ghost writes', () => {
  const storage = createQuotaStorage();
  const store = new SaveStore(storage);
  store.saveGhost('level-01-swap', { timeMs: 1000, frames: [0, 0] });
  store.saveGhost('level-02-momentum', { timeMs: 2000, frames: [1, 1] });

  const nextProgress = { unlockedTo: 2, completed: ['level-01-swap'] };
  const payload = JSON.stringify(nextProgress);
  storage.limit =
    storageUsage(storage) + SAVE_KEYS.progress.length + payload.length - 1;

  assert.equal(store.saveProgress(nextProgress), true);
  assert.equal(storage.getItem(ghostKey('level-01-swap')), null);
  assert.notEqual(storage.getItem(ghostKey('level-02-momentum')), null);
  assert.deepEqual(store.loadProgress(), nextProgress);
});

test('unstamped ghosts evict deterministically regardless of key order', () => {
  // Ghosts written before save stamps existed carry none, and browsers
  // enumerate Storage keys in no reliable order. Equal (missing) stamps
  // break ties by key: the earliest level's ghost goes first, whichever
  // way the enumerator lists them — here reversed insertion order.
  const storage = createQuotaStorage(true);
  const store = new SaveStore(storage);
  for (const levelId of [
    'level-03-elevator',
    'level-01-swap',
    'level-02-momentum',
  ]) {
    storage.setItem(
      ghostKey(levelId),
      JSON.stringify({ levelId, timeMs: 1000, frames: [1, 1] }),
    );
  }

  const newest = { timeMs: 4000, frames: [4, 4] };
  const payload = JSON.stringify({
    ...newest,
    levelId: 'level-04-stalker',
    savedAt: Date.now(),
  });
  storage.limit =
    storageUsage(storage) + ghostKey('level-04-stalker').length + payload.length - 1;

  assert.equal(store.saveGhost('level-04-stalker', newest), true);
  assert.equal(storage.getItem(ghostKey('level-01-swap')), null);
  assert.notEqual(storage.getItem(ghostKey('level-03-elevator')), null);
  assert.notEqual(storage.getItem(ghostKey('level-02-momentum')), null);
});

test('quota eviction finds ghosts on a storage without key()/length', () => {
  const inner = createMemoryStorage();
  inner.setItem(
    ghostKey('level-01-swap'),
    JSON.stringify({ levelId: 'level-01-swap', timeMs: 1000, frames: [1, 1] }),
  );
  inner.setItem(
    ghostKey('level-02-momentum'),
    JSON.stringify({ levelId: 'level-02-momentum', timeMs: 2000, frames: [2, 2] }),
  );
  let failuresLeft = 1;
  const storage: StorageLike = {
    getItem: (key) => inner.getItem(key),
    removeItem: (key) => inner.removeItem(key),
    setItem: (key, value) => {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        // Legacy browsers surface quota as a coded Error, not a DOMException.
        throw Object.assign(new Error('QuotaExceededError'), { code: 22 });
      }
      inner.setItem(key, value);
    },
  };
  const store = new SaveStore(storage);

  // Stored keys on this stub live in the inner map, so mirror them as own
  // properties the way a real Storage object exposes them.
  Object.assign(storage, {
    [ghostKey('level-01-swap')]: inner.getItem(ghostKey('level-01-swap')),
    [ghostKey('level-02-momentum')]: inner.getItem(
      ghostKey('level-02-momentum'),
    ),
  });
  const removeItem = storage.removeItem.bind(storage);
  storage.removeItem = (key) => {
    delete (storage as unknown as Record<string, unknown>)[key];
    removeItem(key);
  };

  assert.equal(
    store.saveGhost('level-03-elevator', { timeMs: 3000, frames: [3, 3] }),
    true,
  );
  assert.equal(inner.getItem(ghostKey('level-01-swap')), null);
  assert.notEqual(inner.getItem(ghostKey('level-02-momentum')), null);
  assert.equal(store.loadGhost('level-03-elevator')?.timeMs, 3000);
});

test('bare-number best times and spark index lists normalize to the schema', () => {
  const storage = createMemoryStorage();
  storage.setItem(
    SAVE_KEYS.best,
    JSON.stringify({ 'level-02-momentum': 42180 }),
  );
  storage.setItem(
    SAVE_KEYS.sparks,
    JSON.stringify({ 'level-02-momentum': [0, 1] }),
  );
  const store = new SaveStore(storage);
  assert.deepEqual(store.loadBest(), {
    'level-02-momentum': { timeMs: 42180, deaths: 0, assist: false },
  });
  assert.deepEqual(store.loadSparks(), { 'level-02-momentum': 0b011 });
});

test('a quota failure with no ghost left returns false without changing data', () => {
  const storage = createQuotaStorage();
  const store = new SaveStore(storage);
  store.saveProgress({ unlockedTo: 2, completed: ['level-01-swap'] });
  storage.limit = storageUsage(storage);

  assert.equal(
    store.saveGhost('level-01-swap', { timeMs: 1000, frames: [0, 0] }),
    false,
  );
  assert.deepEqual(store.loadProgress(), {
    unlockedTo: 2,
    completed: ['level-01-swap'],
  });
  assert.equal(store.loadGhost('level-01-swap'), null);
});

test('in-memory fallback is shared across instances when localStorage is denied', () => {
  function assertSharedSession(): void {
    const first = new SaveStore();
    assert.equal(first.isPersistent, false);
    assert.equal(
      first.saveProgress({ unlockedTo: 5, completed: ['level-01-swap'] }),
      true,
    );
    const expected = { unlockedTo: 5, completed: ['level-01-swap'] };
    assert.deepEqual(new SaveStore().loadProgress(), expected);
    assert.deepEqual(createSaveStore().loadProgress(), expected);
    assert.deepEqual(SaveStore.loadProgress(), expected);
    assert.deepEqual(loadProgress(), expected);
  }

  withDeniedLocalStorage(assertSharedSession);
  withDeniedLocalStorage(assertSharedSession, 'read');
});

test('sparks, best, settings and PB ghosts share the fallback bucket', () => {
  withDeniedLocalStorage(() => {
    const first = new SaveStore();
    assert.equal(first.saveSparks({ 'level-01-swap': 0b101 }), true);
    assert.equal(
      first.saveBest({
        'level-01-swap': { timeMs: 42180, deaths: 2, assist: false },
      }),
      true,
    );
    assert.equal(first.saveSettings({ assist: true, volume: 0.5 }), true);
    assert.equal(
      first.saveGhost('level-01-swap', { timeMs: 42180, frames: [1.25, 2.5] }),
      true,
    );

    const second = new SaveStore();
    assert.deepEqual(second.loadSparks(), { 'level-01-swap': 0b101 });
    assert.deepEqual(second.loadBest(), {
      'level-01-swap': { timeMs: 42180, deaths: 2, assist: false },
    });
    assert.deepEqual(second.loadSettings(), {
      assist: true,
      ghost: true,
      postFx: true,
      muted: false,
      volume: 0.5,
    });
    assert.deepEqual(second.loadGhost('level-01-swap'), {
      levelId: 'level-01-swap',
      timeMs: 42180,
      assist: false,
      frames: [1.25, 2.5],
    });

    // The read-before-write PB rule spans instances on the shared bucket.
    assert.equal(
      second.saveGhost('level-01-swap', { timeMs: 50000, frames: [9, 9] }),
      false,
    );
    assert.deepEqual(first.loadGhost('level-01-swap')?.frames, [1.25, 2.5]);
    assert.equal(
      second.saveGhost('level-01-swap', { timeMs: 40000, frames: [3, 3] }),
      true,
    );
    assert.deepEqual(first.loadGhost('level-01-swap'), {
      levelId: 'level-01-swap',
      timeMs: 40000,
      assist: false,
      frames: [3, 3],
    });
  });
});

test('an explicit storage stays isolated from the shared fallback', () => {
  withDeniedLocalStorage(() => {
    const fallbackStore = new SaveStore();
    assert.equal(
      fallbackStore.saveProgress({ unlockedTo: 5, completed: [] }),
      true,
    );

    const explicit = createMemoryStorage();
    const isolated = new SaveStore(explicit);
    assert.deepEqual(isolated.loadProgress(), { unlockedTo: 1, completed: [] });
    assert.equal(
      isolated.saveProgress({ unlockedTo: 2, completed: [] }),
      true,
    );

    assert.deepEqual(fallbackStore.loadProgress(), {
      unlockedTo: 5,
      completed: [],
    });
    assert.deepEqual(new SaveStore(explicit).loadProgress(), {
      unlockedTo: 2,
      completed: [],
    });
  });
});
