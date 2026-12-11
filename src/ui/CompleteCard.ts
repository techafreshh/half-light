export const COMPLETE_CARD_TICK_RATE = 60;
export const DEFAULT_COMPLETE_NARRATIVE =
  'The world catches up when you stop moving.';

/** The fixed story beats; authored level data wins when it is present. */
export const LOCKED_NARRATIVE_LINES: Readonly<Record<string, string>> = {
  'level-01-swap': "The lamp went out a long time ago. You're what's left of it.",
  'level-05-the-bridge':
    'The dark remembers backward. Something down there is eating the rest.',
  'level-09-the-knot':
    "It isn't part of the past. It's what's left when the past is gone.",
};

export function narrativeAfterForLevel(
  levelId: string | null | undefined,
  authored?: string | null,
): string {
  return (
    authored ??
    (levelId ? LOCKED_NARRATIVE_LINES[levelId] : undefined) ??
    DEFAULT_COMPLETE_NARRATIVE
  );
}

export interface CompleteCardInput {
  timerTicks: number;
  deaths: number;
  sparks: number;
  sparkTotal?: number;
  /** Authored level line; shown verbatim when present. */
  narrativeAfter?: string | null;
  levelId?: string | null;
  levelName?: string;
}

export interface CompleteCardView {
  timeSeconds: number;
  timeLabel: string;
  deaths: number;
  deathsLabel: string;
  sparks: number;
  sparkTotal: number;
  sparksLabel: string;
  statsLabel: string;
  narrative: string;
}

function nonNegativeInteger(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : fallback;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatCompleteTime(
  timerTicks: number,
  tickRate: number = COMPLETE_CARD_TICK_RATE,
): string {
  const rate = tickRate > 0 ? tickRate : COMPLETE_CARD_TICK_RATE;
  const totalSeconds = Math.floor(nonNegativeInteger(timerTicks) / rate);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${pad(seconds)}`;
}

export function createCompleteCardView(
  input: CompleteCardInput,
): CompleteCardView {
  const timeSeconds = Math.floor(
    nonNegativeInteger(input.timerTicks) / COMPLETE_CARD_TICK_RATE,
  );
  const timeLabel = formatCompleteTime(input.timerTicks);
  const deaths = nonNegativeInteger(input.deaths);
  const deathsLabel = `Deaths ${deaths}`;
  const sparkTotal = Math.max(0, nonNegativeInteger(input.sparkTotal, 3));
  const sparks = Math.min(sparkTotal, nonNegativeInteger(input.sparks));
  const sparksLabel = `Sparks ${sparks}/${sparkTotal}`;
  return {
    timeSeconds,
    timeLabel,
    deaths,
    deathsLabel,
    sparks,
    sparkTotal,
    sparksLabel,
    statsLabel: `Time ${timeLabel} · ${deathsLabel} · ${sparksLabel}`,
    narrative: narrativeAfterForLevel(input.levelId, input.narrativeAfter),
  };
}

export interface CompleteCardOptions {
  root?: HTMLElement | null;
  stats?: HTMLElement | null;
  narrative?: HTMLElement | null;
  document?: Document | null;
}

function resolveDocument(options: CompleteCardOptions): Document | null {
  if (options.document) return options.document;
  if (options.root?.ownerDocument) return options.root.ownerDocument;
  return typeof document === 'undefined' ? null : document;
}

/**
 * Complete card: the run's time, deaths and sparks plus the level's locked
 * narrative line. It never mutates the sim; main feeds it the state snapshot
 * on the transition to Complete.
 */
export class CompleteCard {
  readonly root: HTMLElement | null;
  readonly statsElement: HTMLElement | null;
  readonly narrativeElement: HTMLElement | null;
  view: CompleteCardView = createCompleteCardView({
    timerTicks: 0,
    deaths: 0,
    sparks: 0,
    sparkTotal: 3,
  });

  constructor(options: CompleteCardOptions = {}) {
    const doc = resolveDocument(options);
    this.root =
      options.root ??
      doc?.getElementById('screen-complete') ??
      doc?.querySelector<HTMLElement>('#screen-complete') ??
      null;
    this.statsElement =
      options.stats ??
      this.root?.querySelector<HTMLElement>('#complete-stats') ??
      doc?.getElementById('complete-stats') ??
      null;
    this.narrativeElement =
      options.narrative ??
      this.root?.querySelector<HTMLElement>('#complete-narrative') ??
      doc?.getElementById('complete-narrative') ??
      null;
    this.render();
  }

  update(input: CompleteCardInput): CompleteCardView {
    this.view = createCompleteCardView(input);
    this.render();
    return this.view;
  }

  reset(narrative = DEFAULT_COMPLETE_NARRATIVE): CompleteCardView {
    return this.update({
      timerTicks: 0,
      deaths: 0,
      sparks: 0,
      sparkTotal: 3,
      narrativeAfter: narrative,
    });
  }

  render(): this {
    const view = this.view;
    if (this.narrativeElement) {
      this.narrativeElement.textContent = view.narrative;
      this.narrativeElement.dataset.completeNarrative = view.narrative;
    }
    if (this.statsElement) {
      this.statsElement.textContent = view.statsLabel;
      this.statsElement.dataset.completeStats = view.statsLabel;
      this.statsElement.dataset.time = view.timeLabel;
      this.statsElement.dataset.timeSeconds = String(view.timeSeconds);
      this.statsElement.dataset.deaths = String(view.deaths);
      this.statsElement.dataset.sparks = String(view.sparks);
      this.statsElement.dataset.sparksTotal = String(view.sparkTotal);
    }
    if (this.root) {
      this.root.dataset.time = view.timeLabel;
      this.root.dataset.deaths = String(view.deaths);
      this.root.dataset.sparks = String(view.sparks);
      this.root.dataset.sparksTotal = String(view.sparkTotal);
      this.root.dataset.narrative = view.narrative;
    }
    return this;
  }

  setVisible(visible: boolean): this {
    if (this.root) this.root.hidden = !visible;
    return this;
  }
}

export const formatCompleteCardTime = formatCompleteTime;
export const buildCompleteCard = createCompleteCardView;
export const renderCompleteCard = createCompleteCardView;
export const createCompleteCard = (
  options?: CompleteCardOptions,
): CompleteCard => new CompleteCard(options);

export default CompleteCard;
