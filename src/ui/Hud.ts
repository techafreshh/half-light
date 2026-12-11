import type { SimState } from '../sim/types.ts';

export const HUD_TICK_RATE = 60;
export const HUD_TIMER_ID = 'hud-timer';
export const HUD_DEATHS_ID = 'hud-deaths';
export const HUD_STATS_ID = 'hud-stats';

function nonNegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, value)
    : 0;
}

/** HUD clock is elapsed level time, not wall time: minutes:seconds. */
export function formatHudTime(
  timerTicks: number,
  tickRate: number = HUD_TICK_RATE,
): string {
  const rate =
    Number.isFinite(tickRate) && tickRate > 0 ? tickRate : HUD_TICK_RATE;
  const totalSeconds = Math.floor(nonNegative(timerTicks) / rate);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatHudDeaths(deaths: number): string {
  return `Deaths ${Math.floor(nonNegative(deaths))}`;
}

export interface HudState {
  timerTicks: number;
  deaths: number;
  timer: string;
  timerSeconds: number;
  deathsLabel: string;
}

export interface HudOptions {
  root?: HTMLElement | null;
  timer?: HTMLElement | null;
  deaths?: HTMLElement | null;
  document?: Document | null;
  tickRate?: number;
}

export interface HudReadable {
  timerTicks: number;
  deaths: number;
}

function isElement(value: unknown): value is HTMLElement {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as HTMLElement).querySelector === 'function'
  );
}

function isDocument(value: unknown): value is Document {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Document).querySelector === 'function' &&
    typeof (value as Document).getElementById === 'function'
  );
}

function resolveDocument(options: HudOptions): Document | null {
  if (options.document) return options.document;
  return typeof document === 'undefined' ? null : document;
}

/**
 * The only always-visible run chrome: elapsed time and deaths, top-centre.
 * It reads SimState and writes text/attributes; it never mutates the sim.
 */
export class Hud {
  readonly root: HTMLElement | null;
  readonly timerElement: HTMLElement | null;
  readonly deathsElement: HTMLElement | null;

  private readonly tickRate: number;
  private stateValue: HudState;

  constructor(options: HudOptions | HTMLElement | Document = {}) {
    let resolved: HudOptions;
    if (isDocument(options)) {
      resolved = { document: options };
    } else if (isElement(options)) {
      resolved = { root: options };
    } else {
      resolved = options;
    }
    const doc = resolveDocument(resolved);
    const root =
      resolved.root ??
      doc?.getElementById('screen-playing') ??
      doc?.querySelector<HTMLElement>('[data-hud="stats"]') ??
      null;
    this.root = root;
    this.tickRate =
      resolved.tickRate && resolved.tickRate > 0
        ? resolved.tickRate
        : HUD_TICK_RATE;
    this.timerElement =
      resolved.timer ??
      root?.querySelector<HTMLElement>('[data-hud="timer"], #hud-timer') ??
      doc?.getElementById(HUD_TIMER_ID) ??
      null;
    this.deathsElement =
      resolved.deaths ??
      root?.querySelector<HTMLElement>('[data-hud="deaths"], #hud-deaths') ??
      doc?.getElementById(HUD_DEATHS_ID) ??
      null;
    this.stateValue = {
      timerTicks: 0,
      deaths: 0,
      timer: formatHudTime(0, this.tickRate),
      timerSeconds: 0,
      deathsLabel: formatHudDeaths(0),
    };
    this.renderValues(0, 0);
  }

  get state(): HudState {
    return { ...this.stateValue };
  }

  get timerTicks(): number {
    return this.stateValue.timerTicks;
  }

  get deaths(): number {
    return this.stateValue.deaths;
  }

  /** Accept a SimState, a `{timerTicks, deaths}` slice, or a raw tick count. */
  update(
    source: SimState | HudReadable | number,
    deathsOverride?: number,
  ): HudState {
    let timerTicks = 0;
    let deaths = 0;
    if (typeof source === 'number') {
      timerTicks = source;
      deaths = deathsOverride ?? this.stateValue.deaths;
    } else if (
      source &&
      typeof source === 'object' &&
      'persistent' in source &&
      source.persistent
    ) {
      timerTicks = source.persistent.timerTicks;
      deaths = source.persistent.deaths;
    } else if (source && typeof source === 'object') {
      const readable = source as Partial<HudReadable>;
      timerTicks = readable.timerTicks ?? 0;
      deaths = readable.deaths ?? 0;
    }
    this.renderValues(timerTicks, deaths);
    return this.state;
  }

  setState(source: SimState | HudReadable | number): HudState {
    return this.update(source);
  }

  render(source: SimState | HudReadable | number): HudState {
    return this.update(source);
  }

  setTimer(timerTicks: number): HudState {
    this.renderValues(timerTicks, this.stateValue.deaths);
    return this.state;
  }

  setDeaths(deaths: number): HudState {
    this.renderValues(this.stateValue.timerTicks, deaths);
    return this.state;
  }

  getState(): HudState {
    return this.state;
  }

  private renderValues(timerTicks: number, deaths: number): void {
    const ticks = Math.floor(nonNegative(timerTicks));
    const deathCount = Math.floor(nonNegative(deaths));
    const timerSeconds = Math.floor(ticks / this.tickRate);
    const timer = formatHudTime(ticks, this.tickRate);
    const deathsLabel = formatHudDeaths(deathCount);
    this.stateValue = {
      timerTicks: ticks,
      deaths: deathCount,
      timer,
      timerSeconds,
      deathsLabel,
    };

    if (this.timerElement) {
      this.timerElement.textContent = timer;
      this.timerElement.dataset.hudTimer = timer;
      this.timerElement.dataset.timerTicks = String(ticks);
      this.timerElement.dataset.timerSeconds = String(timerSeconds);
    }
    if (this.deathsElement) {
      this.deathsElement.textContent = deathsLabel;
      this.deathsElement.dataset.hudDeaths = String(deathCount);
    }
    if (this.root) {
      this.root.dataset.hudTimer = timer;
      this.root.dataset.timerTicks = String(ticks);
      this.root.dataset.timerSeconds = String(timerSeconds);
      this.root.dataset.deaths = String(deathCount);
    }
  }
}

export const formatTimer = formatHudTime;
export const formatTime = formatHudTime;
export const createHud = (options?: HudOptions | HTMLElement | Document): Hud =>
  new Hud(options);

export default Hud;
