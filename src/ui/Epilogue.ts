import type { BestState, SparksState } from '../storage/SaveStore.ts';

export const EPILOGUE_FINAL_LINE =
  "You were the last light of a small lamp. It's enough.";
export const EPILOGUE_LINE = EPILOGUE_FINAL_LINE;
export const FINAL_LINE = EPILOGUE_FINAL_LINE;
export const EPILOGUE_LEVEL_COUNT = 10;
export const EPILOGUE_SPARKS_PER_LEVEL = 3;
export const EPILOGUE_SPARK_TOTAL =
  EPILOGUE_LEVEL_COUNT * EPILOGUE_SPARKS_PER_LEVEL;

export interface EpilogueSource {
  best?: BestState;
  sparks?: SparksState;
}

export interface EpilogueTotals {
  timeMs: number;
  timeLabel: string;
  deaths: number;
  deathsLabel: string;
  sparks: number;
  sparksTotal: number;
  sparksLabel: string;
  totalsLabel: string;
  line: string;
}

export interface EpilogueOptions {
  root?: HTMLElement | null;
  line?: HTMLElement | null;
  totals?: HTMLElement | null;
  document?: Document | null;
  source?: EpilogueSource;
}

function nonNegativeInteger(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : fallback;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Totals can pass an hour across ten levels; keep hours explicit when so. */
export function formatEpilogueTime(timeMs: number): string {
  const totalSeconds = Math.floor(nonNegativeInteger(timeMs) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${minutes}:${pad(seconds)}`;
}

function sparkBits(mask: number): number {
  let count = 0;
  for (let bit = 0; bit < EPILOGUE_SPARKS_PER_LEVEL; bit += 1) {
    if ((mask & (1 << bit)) !== 0) count += 1;
  }
  return count;
}

export function epilogueSparks(sparks: SparksState = {}): number {
  let total = 0;
  for (const raw of Object.values(sparks)) {
    total += sparkBits(nonNegativeInteger(raw) & 0b111);
  }
  return Math.max(0, Math.min(EPILOGUE_SPARK_TOTAL, total));
}

export function epilogueTotals(
  best: BestState = {},
  sparks: SparksState = {},
): EpilogueTotals {
  let timeMs = 0;
  let deaths = 0;
  for (const entry of Object.values(best)) {
    timeMs += nonNegativeInteger(entry.timeMs);
    deaths += nonNegativeInteger(entry.deaths);
  }
  const collectedSparks = epilogueSparks(sparks);
  const timeLabel = formatEpilogueTime(timeMs);
  const deathsLabel = `Deaths ${deaths}`;
  const sparksLabel = `Sparks ${collectedSparks}/${EPILOGUE_SPARK_TOTAL}`;
  return {
    timeMs,
    timeLabel,
    deaths,
    deathsLabel,
    sparks: collectedSparks,
    sparksTotal: EPILOGUE_SPARK_TOTAL,
    sparksLabel,
    totalsLabel: `Time ${timeLabel} · ${deathsLabel} · ${sparksLabel}`,
    line: EPILOGUE_FINAL_LINE,
  };
}

export function computeEpilogueTotals(
  source: EpilogueSource = {},
): EpilogueTotals {
  return epilogueTotals(source.best, source.sparks);
}

function resolveDocument(options: EpilogueOptions): Document | null {
  if (options.document) return options.document;
  if (options.root?.ownerDocument) return options.root.ownerDocument;
  return typeof document === 'undefined' ? null : document;
}

/**
 * Epilogue screen: aggregate PB time and deaths plus the persistent spark
 * count, then the one locked closing line. Totals come from the save store so
 * a reload before the finale still shows the honest run record.
 */
export class Epilogue {
  readonly root: HTMLElement | null;
  readonly lineElement: HTMLElement | null;
  readonly totalsElement: HTMLElement | null;
  totals: EpilogueTotals = epilogueTotals();

  private readonly document: Document | null;

  constructor(options: EpilogueOptions = {}) {
    this.document = resolveDocument(options);
    this.root =
      options.root ??
      this.document?.getElementById('screen-epilogue') ??
      this.document?.querySelector<HTMLElement>('#screen-epilogue') ??
      null;
    this.lineElement =
      options.line ??
      this.root?.querySelector<HTMLElement>('#epilogue-line') ??
      this.document?.getElementById('epilogue-line') ??
      null;
    this.totalsElement =
      options.totals ??
      this.root?.querySelector<HTMLElement>('#epilogue-totals') ??
      this.document?.getElementById('epilogue-totals') ??
      null;
    if (options.source) this.update(options.source);
    else this.render();
  }

  update(source: EpilogueSource = {}): EpilogueTotals {
    this.totals = computeEpilogueTotals(source);
    this.render();
    return this.getTotals();
  }

  updateFromSave(best: BestState, sparks: SparksState): EpilogueTotals {
    return this.update({ best, sparks });
  }

  getTotals(): EpilogueTotals {
    return { ...this.totals };
  }

  render(): this {
    const totals = this.totals;
    if (this.lineElement) {
      this.lineElement.textContent = totals.line;
      this.lineElement.dataset.finalLine = totals.line;
    }
    if (this.totalsElement) {
      this.totalsElement.textContent = totals.totalsLabel;
      this.totalsElement.dataset.totalTime = totals.timeLabel;
      this.totalsElement.dataset.time = totals.timeLabel;
      this.totalsElement.dataset.totalTimeMs = String(totals.timeMs);
      this.totalsElement.dataset.totalDeaths = String(totals.deaths);
      this.totalsElement.dataset.deaths = String(totals.deaths);
      this.totalsElement.dataset.totalSparks = String(totals.sparks);
      this.totalsElement.dataset.sparks = String(totals.sparks);
      this.totalsElement.dataset.sparkTotal = String(totals.sparksTotal);
    }
    if (this.root) {
      this.root.dataset.totalTime = totals.timeLabel;
      this.root.dataset.time = totals.timeLabel;
      this.root.dataset.totalTimeMs = String(totals.timeMs);
      this.root.dataset.totalDeaths = String(totals.deaths);
      this.root.dataset.deaths = String(totals.deaths);
      this.root.dataset.totalSparks = String(totals.sparks);
      this.root.dataset.sparks = String(totals.sparks);
      this.root.dataset.sparkTotal = String(totals.sparksTotal);
      this.root.dataset.finalLine = totals.line;
    }
    return this;
  }

  setVisible(visible: boolean): this {
    if (this.root) this.root.hidden = !visible;
    return this;
  }
}

export const renderEpilogueTotals = epilogueTotals;
export const buildEpilogueTotals = computeEpilogueTotals;
export const createEpilogue = (options?: EpilogueOptions): Epilogue =>
  new Epilogue(options);

export default Epilogue;
