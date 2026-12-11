import { LEVEL_REGISTRY } from '../levels/index.ts';
import type {
  BestState,
  ProgressState,
  SparksState,
} from '../storage/SaveStore.ts';

export const LEVEL_GRID_SIZE = 10;
export const LEVEL_SPARKS_PER_LEVEL = 3;
export const LEVEL_SPARK_TOTAL = LEVEL_GRID_SIZE * LEVEL_SPARKS_PER_LEVEL;

export interface LevelGridLevel {
  level: number;
  id: string;
  name: string;
}

/** The grid is the collection record for the same ten-slot registry. */
export const LEVEL_GRID_LEVELS: readonly LevelGridLevel[] = LEVEL_REGISTRY.map(
  ({ level, id, name }) => ({ level, id, name }),
);

export interface LevelGridTile {
  level: number;
  index: number;
  id: string;
  name: string;
  locked: boolean;
  completed: boolean;
  sparks: number;
  sparksTotal: number;
  sparksLabel: string;
  bestTimeMs: number | null;
  bestTimeLabel: string;
  deaths: number | null;
  deathsLabel: string;
  assist: boolean;
  assistLabel: string;
  meta: string;
}

export interface LevelGridData {
  progress?: ProgressState;
  sparks?: SparksState;
  best?: BestState;
  /** Current Assist setting, used as a marker before a best run exists. */
  assist?: boolean;
  levels?: readonly LevelGridLevel[];
}

export interface LevelGridOptions extends LevelGridData {
  root?: HTMLElement | null;
  document?: Document | null;
}

function nonNegativeInteger(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : fallback;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Best times show centiseconds so a PB race stays meaningful. */
export function formatLevelTime(timeMs: number): string {
  const totalCentiseconds = Math.floor(nonNegativeInteger(timeMs) / 10);
  const minutes = Math.floor(totalCentiseconds / 6000);
  const seconds = Math.floor(totalCentiseconds / 100) % 60;
  const centiseconds = totalCentiseconds % 100;
  return `${minutes}:${pad(seconds)}.${pad(centiseconds)}`;
}

/** Persisted sparks are a 3-bit mask; count bits rather than trusting labels. */
export function sparkCount(mask: number | undefined): number {
  const safe = nonNegativeInteger(mask) & 7;
  let count = 0;
  for (let bit = 0; bit < LEVEL_SPARKS_PER_LEVEL; bit += 1) {
    if ((safe & (1 << bit)) !== 0) count += 1;
  }
  return count;
}

export function sparkCountLabel(count: number): string {
  const safe = Math.max(0, Math.min(LEVEL_SPARKS_PER_LEVEL, Math.trunc(count) || 0));
  return `${safe}/${LEVEL_SPARKS_PER_LEVEL}`;
}

/** Accept the registry id plus the short level-01 / 1 save keys older data used. */
function levelKeys(level: LevelGridLevel): string[] {
  return [level.id, `level-${pad(level.level)}`, String(level.level)];
}

function levelValue<T>(
  record: Readonly<Record<string, T>>,
  level: LevelGridLevel,
): T | undefined {
  for (const key of levelKeys(level)) {
    if (key in record) return record[key];
  }
  return undefined;
}

function isLevelCompleted(completed: readonly string[], level: LevelGridLevel): boolean {
  return levelKeys(level).some((key) => completed.includes(key));
}

export function buildLevelGridTiles(data: LevelGridData = {}): LevelGridTile[] {
  const levels = data.levels ?? LEVEL_GRID_LEVELS;
  const progress = data.progress ?? { unlockedTo: 1, completed: [] };
  const sparks = data.sparks ?? {};
  const best = data.best ?? {};
  const unlockedTo = Math.max(
    1,
    Math.min(levels.length, nonNegativeInteger(progress.unlockedTo, 1)),
  );

  return levels.map((level, index) => {
    const locked = level.level > unlockedTo;
    const completed = isLevelCompleted(progress.completed, level);
    const sparkTotal = LEVEL_SPARKS_PER_LEVEL;
    const sparksCollected = sparkCount(levelValue(sparks, level));
    const entry = levelValue(best, level);
    const bestTimeMs = entry ? nonNegativeInteger(entry.timeMs) : null;
    const deaths = entry ? nonNegativeInteger(entry.deaths) : null;
    // A PB made with Assist stays flagged; an active Assist setting also
    // marks the tile before the first PB exists.
    const assist = entry?.assist === true || (!locked && data.assist === true);
    return {
      level: level.level,
      index,
      id: level.id,
      name: level.name,
      locked,
      completed,
      sparks: sparksCollected,
      sparksTotal: sparkTotal,
      sparksLabel: `Sparks ${sparkCountLabel(sparksCollected)}`,
      bestTimeMs,
      bestTimeLabel:
        bestTimeMs === null ? 'Best —' : `Best ${formatLevelTime(bestTimeMs)}`,
      deaths,
      deathsLabel: deaths === null ? 'Deaths —' : `Deaths ${deaths}`,
      assist,
      assistLabel: assist ? 'Assist' : '',
      meta: locked ? 'Locked' : completed ? 'Completed' : 'Unlocked',
    };
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** Static markup for the same tile contract; index.html boots the class. */
export function renderLevelGridMarkup(tiles: readonly LevelGridTile[]): string {
  return tiles
    .map(
      (tile) => [
        `<button type="button" class="level-tile" data-game-action="start-level" data-level-index="${tile.index}" data-level-number="${tile.level}" data-level="${tile.level}" data-level-id="${escapeHtml(tile.id)}" data-locked="${tile.locked}" data-lock-state="${tile.locked ? 'locked' : 'unlocked'}" data-sparks="${tile.sparks}" data-sparks-total="${tile.sparksTotal}" data-sparks-label="${sparkCountLabel(tile.sparks)}" aria-label="Level ${tile.level} ${escapeHtml(tile.name)} — ${escapeHtml(tile.meta)} — ${tile.sparksLabel}"${tile.locked ? ' disabled aria-disabled="true"' : ''}>`,
        `<span class="level-tile-number">LEVEL ${pad(tile.level)}</span>`,
        `<span class="level-tile-name">${escapeHtml(tile.name)}</span>`,
        `<span class="level-tile-sparks" data-spark-count="${sparkCountLabel(tile.sparks)}">${escapeHtml(tile.sparksLabel)}</span>`,
        `<span class="level-tile-best" data-best-time="${tile.bestTimeMs ?? ''}">${escapeHtml(tile.bestTimeLabel)}</span>`,
        `<span class="level-tile-deaths" data-best-deaths="${tile.deaths ?? ''}">${escapeHtml(tile.deathsLabel)}</span>`,
        tile.assist
          ? '<span class="level-tile-assist" data-assist="true">Assist</span>'
          : '',
        `<span class="level-tile-meta">${escapeHtml(tile.meta)}</span>`,
        '</button>',
      ].join(''),
    )
    .join('');
}

function resolveDocument(options: LevelGridOptions): Document | null {
  if (options.document) return options.document;
  if (options.root?.ownerDocument) return options.root.ownerDocument;
  return typeof document === 'undefined' ? null : document;
}

/**
 * Renders the ten lock tiles into the shipped grid slot. Click handling stays
 * in main's delegated [data-game-action] listener so the grid and title use one
 * input path; this class owns the view model and the per-tile DOM only.
 */
export class LevelGrid {
  readonly root: HTMLElement | null;
  readonly levels: readonly LevelGridLevel[];
  tiles: LevelGridTile[] = [];

  private readonly document: Document | null;

  constructor(options: LevelGridOptions = {}) {
    this.document = resolveDocument(options);
    this.root =
      options.root ??
      this.document?.getElementById('level-grid') ??
      this.document?.querySelector<HTMLElement>('#level-grid') ??
      null;
    this.levels = options.levels ?? LEVEL_GRID_LEVELS;
    this.update(options);
  }

  update(data: LevelGridData = {}): LevelGridTile[] {
    this.tiles = buildLevelGridTiles({
      ...data,
      levels: data.levels ?? this.levels,
    });
    this.render();
    return this.tiles;
  }

  render(tiles: readonly LevelGridTile[] = this.tiles): this {
    if (!this.root) return this;
    const doc = this.root.ownerDocument ?? this.document;
    if (!doc) return this;
    const fragment = doc.createDocumentFragment();
    for (const tile of tiles) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'level-tile';
      button.dataset.gameAction = 'start-level';
      button.dataset.levelIndex = String(tile.index);
      button.dataset.levelNumber = String(tile.level);
      button.dataset.level = String(tile.level);
      button.dataset.levelId = tile.id;
      button.dataset.locked = String(tile.locked);
      button.dataset.lockState = tile.locked ? 'locked' : 'unlocked';
      button.dataset.sparks = String(tile.sparks);
      button.dataset.sparksTotal = String(tile.sparksTotal);
      button.dataset.sparksLabel = sparkCountLabel(tile.sparks);
      button.setAttribute(
        'aria-label',
        `Level ${tile.level} ${tile.name} — ${tile.meta} — ${tile.sparksLabel}`,
      );
      button.disabled = tile.locked;
      if (tile.locked) button.setAttribute('aria-disabled', 'true');
      if (tile.completed) button.dataset.completed = 'true';
      if (tile.bestTimeMs !== null) {
        button.dataset.bestTime = String(tile.bestTimeMs);
      }
      if (tile.deaths !== null) {
        button.dataset.bestDeaths = String(tile.deaths);
      }
      button.dataset.assist = String(tile.assist);

      const number = doc.createElement('span');
      number.className = 'level-tile-number';
      number.textContent = `LEVEL ${pad(tile.level)}`;

      const name = doc.createElement('span');
      name.className = 'level-tile-name';
      name.textContent = tile.name;

      const sparks = doc.createElement('span');
      sparks.className = 'level-tile-sparks';
      sparks.textContent = tile.sparksLabel;
      sparks.dataset.sparkCount = sparkCountLabel(tile.sparks);

      const bestTime = doc.createElement('span');
      bestTime.className = 'level-tile-best';
      bestTime.textContent = tile.bestTimeLabel;
      if (tile.bestTimeMs !== null) {
        bestTime.dataset.bestTime = String(tile.bestTimeMs);
      }

      const deaths = doc.createElement('span');
      deaths.className = 'level-tile-deaths';
      deaths.textContent = tile.deathsLabel;
      if (tile.deaths !== null) {
        deaths.dataset.bestDeaths = String(tile.deaths);
      }

      const meta = doc.createElement('span');
      meta.className = 'level-tile-meta';
      meta.textContent = tile.meta;

      button.append(number, name, sparks, bestTime, deaths);
      if (tile.assist) {
        const assist = doc.createElement('span');
        assist.className = 'level-tile-assist';
        assist.textContent = tile.assistLabel;
        assist.dataset.assist = 'true';
        button.append(assist);
      }
      button.append(meta);
      fragment.append(button);
    }
    this.root.replaceChildren(fragment);
    this.root.dataset.levelCount = String(tiles.length);
    this.root.dataset.unlockedTo = String(
      tiles.filter((tile) => !tile.locked).length,
    );
    return this;
  }

  getTile(level: number): LevelGridTile | null {
    return this.tiles[level - 1] ?? null;
  }

  setVisible(visible: boolean): this {
    if (this.root) this.root.hidden = !visible;
    return this;
  }
}

export const renderLevelGrid = renderLevelGridMarkup;
export const buildGridTiles = buildLevelGridTiles;
export const createLevelGrid = (options?: LevelGridOptions): LevelGrid =>
  new LevelGrid(options);

export default LevelGrid;
