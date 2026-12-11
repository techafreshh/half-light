/**
 * Optional embedded stem layer. The procedural AudioEngine loop is the
 * complete default; offline-generated ElevenLabs stems can be checked in as
 * sample arrays here and layered over it without changing playback or adding
 * a runtime fetch.
 */
export type StemMode = 'day' | 'night' | 'both';

export interface EmbeddedStem {
  readonly id: string;
  readonly sampleRate: number;
  readonly channels: readonly Float32Array[];
  /** Mix level relative to the synth bed. */
  readonly gain?: number;
  readonly mode?: StemMode;
  /** Loop-relative start offset in seconds. */
  readonly offsetSeconds?: number;
}

/** Stays empty until offline stem generation ships; the synth bed is enough. */
export const EMBEDDED_STEMS: readonly EmbeddedStem[] = [];

export function getEmbeddedStems(): readonly EmbeddedStem[] {
  return EMBEDDED_STEMS;
}

export function hasEmbeddedStems(): boolean {
  return EMBEDDED_STEMS.length > 0;
}

export function stemsForMode(
  mode: 'day' | 'night',
  stems: readonly EmbeddedStem[] = EMBEDDED_STEMS,
): readonly EmbeddedStem[] {
  return stems.filter(
    (stem) => stem.mode === undefined || stem.mode === 'both' || stem.mode === mode,
  );
}

export const stems = {
  embedded: EMBEDDED_STEMS,
  get: getEmbeddedStems,
  has: hasEmbeddedStems,
  forMode: stemsForMode,
} as const;

export default stems;
