import type { GameMode } from '../sim/types';

/**
 * Colours are the game's readability contract, not decoration: Day and Night
 * must be distinguishable from a single sampled pixel or a scene background
 * read, so the canonical values live in one place and never drift per call.
 */
export interface Palette {
  readonly background: string;
  /** Alias used by probes and CSS readers that expect a short name. */
  readonly bg: string;
  readonly surface: string;
  readonly solid: string;
  /** Alias of `solid`, matching level-authoring vocabulary. */
  readonly platform: string;
  readonly solidAlt: string;
  readonly outline: string;
  readonly accent: string;
  readonly wispCore: string;
  readonly wispGlow: string;
  readonly star: string;
  readonly text: string;
}

export const DAY_PALETTE: Palette = Object.freeze({
  background: '#FAF3E3',
  bg: '#FAF3E3',
  surface: '#F1E4C8',
  solid: '#EF7D65',
  platform: '#EF7D65',
  solidAlt: '#F0B44E',
  outline: '#22304A',
  accent: '#EF7D65',
  wispCore: '#FFF8EA',
  wispGlow: '#EF7D65',
  star: '#E8D8B6',
  text: '#22304A',
});

export const NIGHT_PALETTE: Palette = Object.freeze({
  background: '#0B1026',
  bg: '#0B1026',
  surface: '#121A36',
  solid: '#7DF9D4',
  platform: '#7DF9D4',
  solidAlt: '#9B6BFF',
  outline: '#D7FFF4',
  accent: '#7DF9D4',
  wispCore: '#EAFFF8',
  wispGlow: '#7DF9D4',
  star: '#C7D2FF',
  text: '#E7FFF6',
});

/** Aliases keep call sites readable and make the palette easy to find. */
export const DAY = DAY_PALETTE;
export const NIGHT = NIGHT_PALETTE;
export const DAY_BACKGROUND = DAY_PALETTE.background;
export const NIGHT_BACKGROUND = NIGHT_PALETTE.background;

export const PALETTES: Readonly<Record<GameMode, Palette>> = Object.freeze({
  day: DAY_PALETTE,
  night: NIGHT_PALETTE,
});

export function getPalette(mode: GameMode): Palette {
  return PALETTES[mode];
}

export const paletteFor = getPalette;

export const TRAIL_FRESH_COLOR = '#7DF9D4';
export const TRAIL_MID_COLOR = '#9B6BFF';
export const TRAIL_OLD_COLOR = '#FF3B3B';
export const TRAIL_MINT = TRAIL_FRESH_COLOR;
export const TRAIL_VIOLET = TRAIL_MID_COLOR;
export const TRAIL_RED = TRAIL_OLD_COLOR;

/** A history sample reaches full red at five seconds, before the 6 s floor. */
export const TRAIL_HOT_SECONDS = 5;
/** Rewind depth used by the sim; trails stop drawing samples beyond this. */
export const TRAIL_MAX_AGE_SECONDS = 6;
/** The same limits on the fixed 60 Hz tick clock the sim and ring use. */
export const TRAIL_HOT_TICKS = TRAIL_HOT_SECONDS * 60;
export const TRAIL_MAX_AGE_TICKS = TRAIL_MAX_AGE_SECONDS * 60;
export const TRAIL_SAMPLE_TICKS = 6;

/**
 * History is sampled per tick bucket rather than on exact multiples of the
 * sample period: rendering runs at the display rate, so a frame can land
 * between two multiples and would otherwise record no node at all. The bucket
 * advances exactly once per period however the frames fall, and steps in
 * reverse while a Night cursor retreats.
 */
export function trailSampleBucket(tick: number): number {
  const safeTick = Number.isFinite(tick) ? Math.floor(tick) : 0;
  return Math.floor(safeTick / TRAIL_SAMPLE_TICKS);
}

/**
 * Ticks between the live history reference and a recorded sample. Night ages
 * samples against the frozen write head, so this is the one conversion the
 * renderer needs before the colour ramp; clocks that moved backward (a resumed
 * branch) read as fresh rather than negative.
 */
export function trailAgeTicks(referenceTick: number, sampleTick: number): number {
  if (!Number.isFinite(referenceTick) || !Number.isFinite(sampleTick)) {
    return 0;
  }
  return Math.max(0, Math.floor(referenceTick) - Math.floor(sampleTick));
}

export function trailAgeSeconds(
  referenceTick: number,
  sampleTick: number,
): number {
  return trailAgeTicks(referenceTick, sampleTick) / 60;
}

/**
 * Night keeps recording while its read cursor retreats. Once the cursor
 * reaches the buffer floor it holds there, so a stamp must never fall below
 * the oldest retained history tick: trails stay visible and arrive at the
 * red warning instead of being pruned the moment the rewind runs out.
 */
export function nightTrailStamp(
  anchorTick: number,
  elapsedTicks: number,
  maxAgeTicks: number = TRAIL_MAX_AGE_TICKS,
): number {
  const span = Math.max(1, Math.floor(maxAgeTicks));
  const age = Math.min(Math.max(0, elapsedTicks), span - 1);
  return anchorTick - age;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): Rgb {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((part) => part + part)
          .join('')
      : value;
  const parsed = Number.parseInt(full, 16);
  if (!Number.isFinite(parsed) || full.length !== 6) {
    return { r: 0, g: 0, b: 0 };
  }
  return {
    r: ((parsed >> 16) & 0xff) / 255,
    g: ((parsed >> 8) & 0xff) / 255,
    b: (parsed & 0xff) / 255,
  };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const channel = (value: number): string =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

export function mixHex(from: string, to: string, amount: number): string {
  const t = Math.min(1, Math.max(0, amount));
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  return rgbToHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

/**
 * Age -> colour is the only place trail history becomes readable. Fresh
 * history is mint, mid history violet, and anything at or past five seconds
 * is the red "about to be eaten" warning.
 */
export function trailColor(ageSeconds: number): string {
  if (!Number.isFinite(ageSeconds) || ageSeconds <= 0) {
    return TRAIL_FRESH_COLOR;
  }
  if (ageSeconds >= TRAIL_HOT_SECONDS) {
    return TRAIL_OLD_COLOR;
  }
  const progress = ageSeconds / TRAIL_HOT_SECONDS;
  return progress <= 0.5
    ? mixHex(TRAIL_FRESH_COLOR, TRAIL_MID_COLOR, progress * 2)
    : mixHex(TRAIL_MID_COLOR, TRAIL_OLD_COLOR, (progress - 0.5) * 2);
}

export const trailColorHex = trailColor;
export const getTrailColor = trailColor;
export const ageToTrailColor = trailColor;
export const trailColorForAge = trailColor;

export function trailColorForAgeTicks(ageTicks: number): string {
  return trailColor(
    (Number.isFinite(ageTicks) ? Math.max(0, ageTicks) : 0) / 60,
  );
}

/**
 * Rendered trail colour: the continuous ramp sampled in half-second bands
 * centred on the canonical ages (0 mint, 2.5 violet, 5 red). A sampled
 * trail pixel must read as one of the canonical ramp colours, so a fresh
 * segment renders exact mint (not a near-mint blend), mid-age segments
 * render exact violet, and a five-second-old snapshot renders exact red
 * instead of a gradient nobody can identify at a glance. Nearest-band
 * rounding (rather than flooring) keeps the red band solid on the segment
 * whose older endpoint has just crossed five seconds, instead of leaving
 * red only on the single vertex exactly at the boundary.
 */
export function trailColorBanded(ageSeconds: number): string {
  if (!Number.isFinite(ageSeconds) || ageSeconds <= 0) {
    return TRAIL_FRESH_COLOR;
  }
  const banded = Math.min(
    TRAIL_HOT_SECONDS,
    Math.round(ageSeconds * 2) / 2,
  );
  return trailColor(banded);
}

export function trailColorRgb(ageSeconds: number): Rgb {
  return hexToRgb(trailColor(ageSeconds));
}

export function trailColorCss(ageSeconds: number): string {
  return trailColor(ageSeconds);
}

/** Stable list for probes that inspect the colour ramp without calling it. */
export const TRAIL_COLORS = Object.freeze([
  TRAIL_FRESH_COLOR,
  TRAIL_MID_COLOR,
  TRAIL_OLD_COLOR,
]);
