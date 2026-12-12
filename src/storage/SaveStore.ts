/**
 * Versioned localStorage schema. Bumping the version prefix intentionally
 * abandons old data rather than migrating: a jam build only ever ships one
 * schema, and a corrupt/missing value must never prevent boot.
 */
export const SAVE_VERSION = 'v1';
// Keep the prefix literal (not interpolated) so the version bump is explicit.
export const SAVE_PREFIX = 'hl:v1:';

export const SAVE_KEYS = {
  progress: `${SAVE_PREFIX}progress`,
  sparks: `${SAVE_PREFIX}sparks`,
  best: `${SAVE_PREFIX}best`,
  settings: `${SAVE_PREFIX}settings`,
  ghostPrefix: `${SAVE_PREFIX}ghost:`,
} as const;

export const GHOST_KEY_PREFIX = SAVE_KEYS.ghostPrefix;

export function ghostKey(levelId: string): string {
  return `${GHOST_KEY_PREFIX}${levelId}`;
}

export interface ProgressState {
  unlockedTo: number;
  completed: string[];
}

/** Per-level spark bitmask, 0..7 for the three hidden sparks. */
export type SparksState = Record<string, number>;

export interface BestEntry {
  timeMs: number;
  deaths: number;
  assist: boolean;
}

export type BestState = Record<string, BestEntry>;

export interface SettingsState {
  assist: boolean;
  ghost: boolean;
  postFx: boolean;
  muted: boolean;
  volume: number;
}

/**
 * Sparse settings patch. An explicit `undefined` means "leave this setting as
 * it is" — callers commonly build these patches from optional values.
 */
export type SettingsPatch = {
  [K in keyof SettingsState]?: SettingsState[K] | undefined;
};

export interface GhostData {
  levelId: string;
  timeMs: number;
  assist?: boolean;
  /** Quantised [x, y, ...] positions, two numbers per fixed tick. */
  frames: number[];
  /** Optional packed mode per tick: 0 = day, 1 = night. */
  modes?: number[];
}

/**
 * Full snapshot returned by `load()`. `unlockedTo`/`completed` mirror
 * `progress` so callers that only need progression can read it directly.
 */
export interface SaveData extends ProgressState {
  progress: ProgressState;
  sparks: SparksState;
  best: BestState;
  settings: SettingsState;
}

/** Sparse write accepted by `SaveStore.save`; omitted slices stay untouched. */
export interface SavePatch {
  progress?: ProgressState;
  unlockedTo?: number;
  completed?: string[];
  sparks?: SparksState;
  best?: BestState;
  settings?: SettingsPatch;
}

/** The subset of the Storage API the store needs; tests can pass a Map-backed stub. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

export const DEFAULT_PROGRESS: Readonly<ProgressState> = {
  unlockedTo: 1,
  completed: [],
};

export const DEFAULT_SETTINGS: Readonly<SettingsState> = {
  assist: false,
  ghost: true,
  postFx: true,
  muted: false,
  volume: 1,
};

export function defaultProgress(): ProgressState {
  return { unlockedTo: DEFAULT_PROGRESS.unlockedTo, completed: [] };
}

export function defaultSettings(): SettingsState {
  return { ...DEFAULT_SETTINGS };
}

export function defaultSave(): SaveData {
  const progress = defaultProgress();
  return {
    ...progress,
    progress,
    sparks: {},
    best: {},
    settings: defaultSettings(),
  };
}

export function createMemoryStorage(): StorageLike {
  const values = new Map<string, string>();
  return {
    get length(): number {
      return values.size;
    },
    getItem(key: string): string | null {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      values.set(key, value);
    },
    removeItem(key: string): void {
      values.delete(key);
    },
    key(index: number): string | null {
      return Array.from(values.keys())[index] ?? null;
    },
  };
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return null;
    // Touching the API catches browsers that expose localStorage but deny it
    // (privacy modes); those fall back to the shared in-memory store.
    storage.getItem(SAVE_KEYS.progress);
    return storage;
  } catch {
    return null;
  }
}

/**
 * localStorage denial is a property of the page, not of one store instance:
 * two ad-hoc `new SaveStore()` calls in a denied browser must read each
 * other's writes exactly as two stores over a real localStorage would. One
 * bucket per module is the in-memory stand-in for that shared storage (#30).
 */
const sharedFallbackStorage: StorageLike = createMemoryStorage();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Browsers (and test doubles simulating them) disagree on the quota error
 * shape — DOMException name, legacy numeric code, or a message — so match
 * any of them; a misclassified quota error would lose the eviction retry.
 */
function isQuotaExceededError(error: unknown): boolean {
  try {
    if (typeof error === 'string') return /quota|not enough space/i.test(error);
    if (
      error === null ||
      (typeof error !== 'object' && typeof error !== 'function')
    ) {
      return false;
    }
    const record = error as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name : '';
    if (
      name === 'QuotaExceededError' ||
      name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      record.code === 22 ||
      record.code === 1014 ||
      record.code === 'QUOTA_EXCEEDED'
    ) {
      return true;
    }
    const message = typeof record.message === 'string' ? record.message : '';
    return /quota|not enough space|storage[^.]*full|disk full/i.test(
      `${name} ${message}`,
    );
  } catch {
    return false;
  }
}

function asNonNegativeInteger(value: unknown, fallback: number): number {
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric)) return fallback;
  return Math.max(0, Math.trunc(numeric));
}

function normalizeProgress(value: unknown): ProgressState {
  // A bare number/numeric string is tolerated as shorthand for unlockedTo.
  if (typeof value === 'number' || typeof value === 'string') {
    return {
      unlockedTo: Math.max(
        1,
        asNonNegativeInteger(value, DEFAULT_PROGRESS.unlockedTo),
      ),
      completed: [],
    };
  }
  if (!isRecord(value)) return defaultProgress();
  const unlockedTo = Math.max(
    1,
    asNonNegativeInteger(
      value.unlockedTo ?? value.unlockedLevel ?? value.unlocked,
      DEFAULT_PROGRESS.unlockedTo,
    ),
  );
  const completed = Array.isArray(value.completed)
    ? value.completed.filter((id): id is string => typeof id === 'string')
    : [];
  return { unlockedTo, completed: Array.from(new Set(completed)) };
}

function normalizeSparks(value: unknown): SparksState {
  if (!isRecord(value)) return {};
  const sparks: SparksState = {};
  for (const [levelId, raw] of Object.entries(value)) {
    // The canonical form is a 3-bit mask; an index/boolean array naming the
    // collected sparks reads as the same mask.
    const mask = Array.isArray(raw)
      ? raw.reduce((bits, entry, index) => {
          if (entry === true) return bits | (1 << index);
          const numeric =
            typeof entry === 'string' ? Number(entry) : entry;
          const spark =
            typeof numeric === 'number' && Number.isFinite(numeric)
              ? Math.trunc(numeric)
              : -1;
          return spark >= 0 && spark <= 2 ? bits | (1 << spark) : bits;
        }, 0)
      : asNonNegativeInteger(raw, 0);
    if (mask > 0) sparks[levelId] = Math.min(mask, 7);
  }
  return sparks;
}

function normalizeBestEntry(value: unknown): BestEntry | null {
  // A bare number/numeric string is tolerated as shorthand for timeMs, the
  // same shorthand progress accepts for unlockedTo.
  if (typeof value === 'number' || typeof value === 'string') {
    return {
      timeMs: asNonNegativeInteger(value, 0),
      deaths: 0,
      assist: false,
    };
  }
  if (!isRecord(value)) return null;
  return {
    timeMs: asNonNegativeInteger(value.timeMs, 0),
    deaths: asNonNegativeInteger(value.deaths, 0),
    assist: value.assist === true,
  };
}

function normalizeBest(value: unknown): BestState {
  if (!isRecord(value)) return {};
  const best: BestState = {};
  for (const [levelId, raw] of Object.entries(value)) {
    const entry = normalizeBestEntry(raw);
    if (entry) best[levelId] = entry;
  }
  return best;
}

function normalizeSettings(value: unknown): SettingsState {
  if (!isRecord(value)) return defaultSettings();
  return {
    assist: typeof value.assist === 'boolean' ? value.assist : DEFAULT_SETTINGS.assist,
    ghost: typeof value.ghost === 'boolean' ? value.ghost : DEFAULT_SETTINGS.ghost,
    postFx: typeof value.postFx === 'boolean' ? value.postFx : DEFAULT_SETTINGS.postFx,
    muted: typeof value.muted === 'boolean' ? value.muted : DEFAULT_SETTINGS.muted,
    volume:
      typeof value.volume === 'number' && Number.isFinite(value.volume)
        ? Math.min(1, Math.max(0, value.volume))
        : DEFAULT_SETTINGS.volume,
  };
}

/**
 * Drops undefined-valued keys before a patch is merged over the stored slice.
 * `undefined` marks "no value" in a patch built from optionals, but once it is
 * in the merged record normalizeSettings cannot tell it apart from corrupt
 * data and resets the whole setting to DEFAULT_SETTINGS (#29). Only defined
 * values may reach the merge. Spreading a nullish patch is safe, so a JS
 * caller passing nothing behaves as an empty patch.
 */
export function definedSettingsPatch(patch: SettingsPatch): SettingsPatch {
  const defined: SettingsPatch = { ...patch };
  if (defined.assist === undefined) delete defined.assist;
  if (defined.ghost === undefined) delete defined.ghost;
  if (defined.postFx === undefined) delete defined.postFx;
  if (defined.muted === undefined) delete defined.muted;
  if (defined.volume === undefined) delete defined.volume;
  return defined;
}

function normalizeGhost(value: unknown, levelId: string): GhostData | null {
  if (!isRecord(value) || !Array.isArray(value.frames)) return null;
  const frames = value.frames.filter(
    (frame): frame is number => typeof frame === 'number' && Number.isFinite(frame),
  );
  const ghost: GhostData = {
    levelId,
    timeMs: asNonNegativeInteger(value.timeMs, 0),
    assist: value.assist === true,
    frames,
  };
  if (Array.isArray(value.modes)) {
    const modes = value.modes
      .map((mode) =>
        mode === 1 || mode === '1' || mode === 'night' ? 1 : 0,
      );
    if (modes.length > 0) ghost.modes = modes;
  }
  return ghost;
}

export class SaveStore {
  private readonly explicitStorage: StorageLike | null;
  /** Monotonic save stamp so eviction order survives enumerator order. */
  private ghostSavedAt = 0;

  constructor(storage?: StorageLike | null) {
    this.explicitStorage = storage ?? null;
  }

  /**
   * Resolved per access so a store created before localStorage is installed
   * (tests, late browser setup) still binds to it instead of stale memory.
   * A denial lands on the module-wide bucket, so every instance in the page
   * sees the same in-session save.
   */
  private get storage(): StorageLike {
    return this.explicitStorage ?? resolveDefaultStorage() ?? sharedFallbackStorage;
  }

  /** False when the browser denied localStorage and this store is in-memory. */
  get isPersistent(): boolean {
    return this.explicitStorage !== null || resolveDefaultStorage() !== null;
  }

  static defaults(): SaveData {
    return defaultSave();
  }

  static load(storage?: StorageLike | null): SaveData {
    return new SaveStore(storage).load();
  }

  static loadProgress(storage?: StorageLike | null): ProgressState {
    return new SaveStore(storage).loadProgress();
  }

  static loadSparks(storage?: StorageLike | null): SparksState {
    return new SaveStore(storage).loadSparks();
  }

  static loadBest(storage?: StorageLike | null): BestState {
    return new SaveStore(storage).loadBest();
  }

  static loadSettings(storage?: StorageLike | null): SettingsState {
    return new SaveStore(storage).loadSettings();
  }

  load(): SaveData {
    const progress = this.loadProgress();
    return {
      ...progress,
      progress,
      sparks: this.loadSparks(),
      best: this.loadBest(),
      settings: this.loadSettings(),
    };
  }

  /** Write whichever slices are present; omitted slices are left untouched. */
  save(data: SavePatch): boolean {
    let ok = true;
    if (data.progress) {
      ok = this.saveProgress(data.progress) && ok;
    } else if (data.unlockedTo !== undefined || data.completed !== undefined) {
      const current = this.loadProgress();
      ok =
        this.saveProgress({
          unlockedTo: data.unlockedTo ?? current.unlockedTo,
          completed: data.completed ?? current.completed,
        }) && ok;
    }
    if (data.sparks) ok = this.saveSparks(data.sparks) && ok;
    if (data.best) ok = this.saveBest(data.best) && ok;
    if (data.settings) ok = this.saveSettings(data.settings) && ok;
    return ok;
  }

  loadProgress(): ProgressState {
    return normalizeProgress(this.readSlice('progress'));
  }

  /**
   * Reads one slice from its canonical key, falling back to the same slice
   * nested inside a whole-save record written under a legacy/foreign key.
   * Canonical keys always win; a flat whole-save record counts as progress
   * only, never as another slice's data.
   */
  private readSlice(
    slice: 'progress' | 'sparks' | 'best' | 'settings',
  ): unknown {
    const canonical = this.read(SAVE_KEYS[slice]);
    if (canonical !== null) {
      return isRecord(canonical) && slice in canonical
        ? canonical[slice]
        : canonical;
    }
    for (const key of [
      `${SAVE_PREFIX}save`,
      `${SAVE_PREFIX}state`,
      `${SAVE_PREFIX}data`,
    ]) {
      const raw = this.read(key);
      if (raw === null) continue;
      if (isRecord(raw) && slice in raw) return raw[slice];
      if (
        slice === 'progress' &&
        (typeof raw === 'number' ||
          typeof raw === 'string' ||
          (isRecord(raw) &&
            ('unlockedTo' in raw ||
              'unlockedLevel' in raw ||
              'unlocked' in raw ||
              'completed' in raw)))
      ) {
        return raw;
      }
    }
    return null;
  }

  getProgress(): ProgressState {
    return this.loadProgress();
  }

  setProgress(progress: ProgressState): boolean {
    return this.saveProgress(progress);
  }

  saveProgress(progress: ProgressState): boolean {
    return this.write(SAVE_KEYS.progress, normalizeProgress(progress));
  }

  loadSparks(): SparksState {
    return normalizeSparks(this.readSlice('sparks'));
  }

  saveSparks(sparks: SparksState): boolean {
    return this.write(SAVE_KEYS.sparks, normalizeSparks(sparks));
  }

  loadBest(): BestState {
    return normalizeBest(this.readSlice('best'));
  }

  saveBest(best: BestState): boolean {
    return this.write(SAVE_KEYS.best, normalizeBest(best));
  }

  getSettings(): SettingsState {
    return this.loadSettings();
  }

  setSettings(settings: SettingsPatch): boolean {
    return this.saveSettings(settings);
  }

  loadSettings(): SettingsState {
    return normalizeSettings(this.readSlice('settings'));
  }

  saveSettings(settings: SettingsPatch): boolean {
    // Merge over the stored slice, never over DEFAULT_SETTINGS: normalizeSettings
    // falls back to the default for anything it cannot read, which would turn a
    // caller's explicit `undefined` into a reset of that setting (#29).
    const merged = normalizeSettings({
      ...this.loadSettings(),
      ...definedSettingsPatch(settings),
    });
    return this.write(SAVE_KEYS.settings, merged);
  }

  loadGhost(levelId: string): GhostData | null {
    return normalizeGhost(this.read(ghostKey(levelId)), levelId);
  }

  getGhost(levelId: string): GhostData | null {
    return this.loadGhost(levelId);
  }

  /**
   * PB ghosts are replaced only by a strictly faster time. Use
   * `overwriteGhost` for imports or repairs that intentionally bypass the PB
   * rule.
   */
  saveGhost(
    levelId: string,
    ghost: Omit<GhostData, 'levelId'> & Partial<Pick<GhostData, 'levelId'>>,
  ): boolean {
    const existing = this.loadGhost(levelId);
    if (existing && ghost.timeMs >= existing.timeMs) return false;
    return this.writeGhost(levelId, ghost);
  }

  /** Unconditional ghost write for imports, tests and explicit repairs. */
  overwriteGhost(
    levelId: string,
    ghost: Omit<GhostData, 'levelId'> & Partial<Pick<GhostData, 'levelId'>>,
  ): boolean {
    return this.writeGhost(levelId, ghost);
  }

  private writeGhost(
    levelId: string,
    ghost: Omit<GhostData, 'levelId'> & Partial<Pick<GhostData, 'levelId'>>,
  ): boolean {
    const { levelId: _levelId, ...rest } = ghost;
    void _levelId;
    return this.write(ghostKey(levelId), {
      ...rest,
      levelId,
      savedAt: this.nextGhostSavedAt(),
    });
  }

  private nextGhostSavedAt(): number {
    const now = Date.now();
    this.ghostSavedAt = Math.max(now, this.ghostSavedAt + 1);
    return this.ghostSavedAt;
  }

  /** Write a ghost only when it beats the stored PB time. */
  saveGhostIfFaster(
    levelId: string,
    ghost: Omit<GhostData, 'levelId'> & Partial<Pick<GhostData, 'levelId'>>,
  ): boolean {
    return this.saveGhost(levelId, ghost);
  }

  setGhost(
    levelId: string,
    ghost: Omit<GhostData, 'levelId'> & Partial<Pick<GhostData, 'levelId'>>,
  ): boolean {
    return this.saveGhost(levelId, ghost);
  }

  removeGhost(levelId: string): void {
    this.remove(ghostKey(levelId));
  }

  clearGhost(levelId: string): void {
    this.removeGhost(levelId);
  }

  /** Alias for clearAll, for callers that treat the store as a settings bag. */
  reset(): void {
    this.clearAll();
  }

  clearAll(): void {
    this.remove(SAVE_KEYS.progress);
    this.remove(SAVE_KEYS.sparks);
    this.remove(SAVE_KEYS.best);
    this.remove(SAVE_KEYS.settings);
    for (const key of this.allKeys()) {
      if (key.startsWith(SAVE_PREFIX)) this.remove(key);
    }
  }

  private read(key: string): unknown {
    try {
      const raw = this.storage.getItem(key);
      if (raw === null) return null;
      return JSON.parse(raw) as unknown;
    } catch {
      // Corrupt JSON, denied storage, or a stale schema all mean "use defaults".
      return null;
    }
  }

  private write(key: string, value: unknown): boolean {
    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch {
      return false;
    }
    // A full localStorage is survivable: ghost replays are the largest
    // disposable slice, so evict them oldest-first until the write fits.
    const evicted = new Set<string>();
    for (;;) {
      try {
        this.storage.setItem(key, serialized);
        return true;
      } catch (error) {
        if (!isQuotaExceededError(error)) return false;
        const oldest = this.oldestGhostKey(evicted);
        if (oldest === null) return false;
        evicted.add(oldest);
        this.remove(oldest);
        try {
          console.warn(
            `[half-light] localStorage quota exceeded; dropped oldest ghost ${oldest}`,
          );
        } catch {
          // A missing console must not turn a safe fallback into a crash.
        }
      }
    }
  }

  /**
   * Ghost writes carry a save stamp; legacy records without one count as
   * oldest. Browsers enumerate Storage keys in no reliable order (Chrome
   * uses neither insertion nor sorted order), so equal stamps break ties
   * by key — deterministic everywhere, and earliest-level first for the
   * canonical `level-NN-*` ids.
   */
  private oldestGhostKey(excluded: ReadonlySet<string>): string | null {
    let oldest: string | null = null;
    let oldestStamp = Number.POSITIVE_INFINITY;
    for (const key of this.allKeys()) {
      if (!key.startsWith(GHOST_KEY_PREFIX) || excluded.has(key)) continue;
      const raw = this.read(key);
      const stamp =
        isRecord(raw) &&
        typeof raw.savedAt === 'number' &&
        Number.isFinite(raw.savedAt)
          ? raw.savedAt
          : 0;
      if (
        oldest === null ||
        stamp < oldestStamp ||
        (stamp === oldestStamp && key < oldest)
      ) {
        oldest = key;
        oldestStamp = stamp;
      }
    }
    return oldest;
  }

  private remove(key: string): void {
    try {
      this.storage.removeItem(key);
    } catch {
      // A store that cannot remove is still safe to keep using.
    }
  }

  private allKeys(): string[] {
    const keys: string[] = [];
    const seen = new Set<string>();
    const add = (key: string): void => {
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    };
    try {
      if (
        typeof this.storage.key === 'function' &&
        this.storage.length !== undefined
      ) {
        const length = this.storage.length;
        for (let i = 0; i < length; i += 1) {
          const key = this.storage.key(i);
          if (key !== null) add(key);
        }
      }
    } catch {
      // Fall through to the own-keys sweep below.
    }
    // Storage-like doubles are not required to implement key()/length; the
    // stored keys are still reachable as own properties there, and on real
    // Storage objects too. Only keys with a readable value count, which
    // keeps method names on plain-object stubs out of the sweep.
    try {
      for (const key of Object.keys(this.storage)) {
        if (seen.has(key)) continue;
        try {
          if (this.storage.getItem(key) !== null) add(key);
        } catch {
          // An unreadable own key cannot be a ghost worth evicting.
        }
      }
    } catch {
      // Enumeration failure keeps whatever key()/length already found.
    }
    return keys;
  }
}

export function createSaveStore(storage?: StorageLike | null): SaveStore {
  return new SaveStore(storage);
}

let sharedStore: SaveStore | null = null;

export function getSaveStore(): SaveStore {
  sharedStore ??= new SaveStore();
  return sharedStore;
}

/** Module-level store for callers that do not manage their own lifetime. */
export const saveStore: SaveStore = getSaveStore();

export function loadSave(): SaveData {
  return getSaveStore().load();
}

export const load = loadSave;
export const getDefaults = defaultSave;

export function loadProgress(): ProgressState {
  return getSaveStore().loadProgress();
}

export function loadSparks(): SparksState {
  return getSaveStore().loadSparks();
}

export function loadBest(): BestState {
  return getSaveStore().loadBest();
}

export function loadSettings(): SettingsState {
  return getSaveStore().loadSettings();
}

export default SaveStore;
