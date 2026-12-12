import {
  SaveStore,
  defaultSettings,
  definedSettingsPatch,
  type SettingsPatch,
  type SettingsState,
} from '../storage/SaveStore.ts';
import type { SimEvent } from '../sim/events.ts';
import { getEmbeddedStems, stemsForMode } from './stems.ts';

export type AudioMode = 'day' | 'night';

export const SFX_NAMES = [
  'jump',
  'land',
  'swap',
  'death',
  'spark',
  'door',
  'checkpoint',
  'goal',
] as const;

export type SfxName = (typeof SFX_NAMES)[number];

export const DEFAULT_BPM = 84;
export const DEFAULT_LOOP_BEATS = 16;
export const SYNTH_SAMPLE_RATE = 44100;
/** Day resumes from Night slightly flat and slips back to unity. */
export const DAY_RETURN_PITCH = 0.82;
export const DAY_RETURN_SLIP_SECONDS = 0.18;
export const MAX_SFX_LATENCY_MS = 50;

const TWO_PI = Math.PI * 2;
const SFX_HISTORY_LIMIT = 32;

/** Runtime mirror of the versioned save fields the engine owns. */
export interface AudioSettings {
  muted: boolean;
  volume: number;
}

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): AudioParamLike;
  linearRampToValueAtTime(value: number, time: number): AudioParamLike;
  cancelScheduledValues?(time: number): AudioParamLike;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): AudioNodeLike;
  disconnect?(): void;
}

export interface AudioBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly numberOfChannels: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  playbackRate: AudioParamLike;
  loop: boolean;
  start(when?: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: AudioNodeLike;
  createBuffer(
    numberOfChannels: number,
    length: number,
    sampleRate: number,
  ): AudioBufferLike;
  createBufferSource(): AudioBufferSourceLike;
  createGain(): GainNodeLike;
  resume?(): Promise<void> | void;
  suspend?(): Promise<void> | void;
  close?(): Promise<void> | void;
}

export interface SynthLoopData {
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  readonly channels: readonly Float32Array[];
}

export interface SynthLoopOptions {
  bpm?: number;
  beats?: number;
}

export interface SfxTrigger {
  readonly name: SfxName;
  readonly requestedAt: number;
  readonly startedAt: number;
  readonly latencyMs: number;
  readonly mode: AudioMode;
}

export interface AudioDebugState {
  readonly contextState: string;
  readonly unlocked: boolean;
  readonly started: boolean;
  readonly loopStarted: boolean;
  readonly mode: AudioMode;
  readonly muted: boolean;
  readonly volume: number;
  readonly sampleRate: number;
  readonly loopSamples: number;
  readonly loopSeconds: number;
  readonly sfxNames: readonly SfxName[];
  readonly lastSfx: Partial<Record<SfxName, SfxTrigger>>;
  readonly sfxLog: readonly SfxTrigger[];
  readonly sourcesStarted: number;
  readonly lastSwapLatencyMs: number | null;
  /** First 1000 Day samples (channel 0); reversed counterpart below. */
  readonly daySamples: readonly number[];
  /** First 1000 Night samples; entry i is Day sample length-1-i. */
  readonly nightSamples: readonly number[];
}

export interface AudioEngineOptions {
  context?: AudioContextLike | null;
  storage?: SaveStore | null;
  settings?: SettingsPatch;
  sampleRate?: number;
  bpm?: number;
  beats?: number;
}

export type AudioStateListener = (state: AudioDebugState) => void;

type Waveform = 'sine' | 'triangle' | 'saw';

/** Event-to-SFX mapping; swap events also drive the loop direction. */
export const SIM_EVENT_SFX: Readonly<Partial<Record<SimEvent, SfxName>>> = {
  Jumped: 'jump',
  Landed: 'land',
  Died: 'death',
  SparkCollected: 'spark',
  DoorOpened: 'door',
  Checkpoint: 'checkpoint',
  GoalReached: 'goal',
  ChaserCaught: 'death',
  ChaserEscaped: 'goal',
};

export function isSfxName(value: unknown): value is SfxName {
  return (
    typeof value === 'string' &&
    (SFX_NAMES as readonly string[]).includes(value)
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function modulo(value: number, span: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(span) || span <= 0) return 0;
  return ((value % span) + span) % span;
}

function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Deterministic noise keeps rendered SFX byte-identical between loads. */
function createNoise(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

function waveformSample(wave: Waveform, phase: number): number {
  switch (wave) {
    case 'triangle':
      return (2 / Math.PI) * Math.asin(Math.sin(phase));
    case 'saw': {
      const cycles = phase / TWO_PI;
      return 2 * (cycles - Math.floor(cycles + 0.5));
    }
    default:
      return (
        Math.sin(phase) +
        0.24 * Math.sin(phase * 2) +
        0.1 * Math.sin(phase * 3)
      );
  }
}

function addVoice(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  startSeconds: number,
  durationSeconds: number,
  frequency: number,
  amplitude: number,
  pan: number,
  wave: Waveform,
  attackSeconds: number,
  releaseSeconds: number,
  decay?: number,
): void {
  if (
    durationSeconds <= 0 ||
    amplitude === 0 ||
    frequency <= 0 ||
    !Number.isFinite(frequency)
  ) {
    return;
  }
  const length = left.length;
  const startIndex = Math.max(0, Math.floor(startSeconds * sampleRate));
  const endIndex = Math.min(
    length,
    Math.ceil((startSeconds + durationSeconds) * sampleRate),
  );
  const angle = ((clamp(pan, -1, 1) + 1) * Math.PI) / 4;
  const leftGain = Math.cos(angle);
  const rightGain = Math.sin(angle);
  const attack = Math.max(0.0001, Math.min(attackSeconds, durationSeconds * 0.45));
  const release = Math.max(
    0.0001,
    Math.min(releaseSeconds, durationSeconds * 0.6),
  );

  for (let index = startIndex; index < endIndex; index += 1) {
    const time = index / sampleRate - startSeconds;
    if (time < 0 || time > durationSeconds) continue;
    const envelope =
      decay !== undefined
        ? Math.exp(-decay * time)
        : time < attack
          ? time / attack
          : time > durationSeconds - release
            ? Math.max(0, (durationSeconds - time) / release)
            : 1;
    const value =
      waveformSample(wave, TWO_PI * frequency * time) *
      envelope *
      amplitude;
    left[index] += value * leftGain;
    right[index] += value * rightGain;
  }
}

function applyEdgeFades(channels: readonly Float32Array[], sampleRate: number): void {
  const fadeSamples = Math.max(1, Math.round(sampleRate * 0.004));
  for (const channel of channels) {
    const length = channel.length;
    const limit = Math.min(fadeSamples, Math.floor(length / 2));
    for (let index = 0; index < limit; index += 1) {
      const gain = index / limit;
      channel[index] *= gain;
      channel[length - 1 - index] *= gain;
    }
  }
}

function normalizeChannels(channels: readonly Float32Array[], peakTarget: number): void {
  let peak = 0;
  for (const channel of channels) {
    for (let index = 0; index < channel.length; index += 1) {
      peak = Math.max(peak, Math.abs(channel[index]));
    }
  }
  if (peak <= 0) return;
  const scale = peakTarget / peak;
  for (const channel of channels) {
    for (let index = 0; index < channel.length; index += 1) {
      channel[index] *= scale;
    }
  }
}

const LOOP_CHORDS = [
  [45, 48, 52],
  [41, 45, 48],
  [48, 52, 55],
  [43, 47, 50],
] as const;
const LOOP_BASS = [33, 29, 36, 31] as const;
const LOOP_MELODY = [69, 65, 72, 67] as const;
const LOOP_ARP = [0, 2, 1, 2, 0, 1, 2, 1] as const;

/**
 * Render the Day loop as plain sample data. Keeping synthesis context-free
 * means the reversed Night buffer can be built once at load and compared
 * sample-for-sample without touching WebAudio.
 */
export function renderSynthLoop(
  sampleRate: number = SYNTH_SAMPLE_RATE,
  options: SynthLoopOptions = {},
): SynthLoopData {
  const rate =
    Number.isFinite(sampleRate) && sampleRate > 0
      ? Math.round(sampleRate)
      : SYNTH_SAMPLE_RATE;
  const bpm = clamp(options.bpm ?? DEFAULT_BPM, 30, 220);
  const requestedBeats = Math.max(
    4,
    Math.round(options.beats ?? DEFAULT_LOOP_BEATS),
  );
  const bars = Math.max(1, Math.round(requestedBeats / 4));
  const beats = bars * 4;
  const secondsPerBeat = 60 / bpm;
  const barSeconds = secondsPerBeat * 4;
  const duration = beats * secondsPerBeat;
  const length = Math.max(1, Math.round(duration * rate));
  const left = new Float32Array(length);
  const right = new Float32Array(length);

  for (let bar = 0; bar < bars; bar += 1) {
    const barStart = bar * barSeconds;
    const chord = LOOP_CHORDS[bar % LOOP_CHORDS.length];
    const chordPans = [-0.34, 0.24, 0];

    chord.forEach((midi, toneIndex) => {
      addVoice(
        left,
        right,
        rate,
        barStart,
        barSeconds * 0.98,
        midiToHz(midi),
        0.095,
        chordPans[toneIndex] ?? 0,
        'sine',
        0.42,
        0.68,
      );
    });

    addVoice(
      left,
      right,
      rate,
      barStart,
      barSeconds * 0.86,
      midiToHz(LOOP_BASS[bar % LOOP_BASS.length]),
      0.145,
      0,
      'triangle',
      0.02,
      0.16,
    );

    for (let step = 0; step < 8; step += 1) {
      const arpIndex = LOOP_ARP[(step + bar) % LOOP_ARP.length];
      const midi = chord[arpIndex % chord.length] + 12;
      addVoice(
        left,
        right,
        rate,
        barStart + step * (secondsPerBeat / 2),
        secondsPerBeat * 0.42,
        midiToHz(midi),
        0.055,
        step % 2 === 0 ? -0.28 : 0.28,
        'sine',
        0.005,
        0.08,
        2.6,
      );
    }

    addVoice(
      left,
      right,
      rate,
      barStart,
      secondsPerBeat * 1.35,
      midiToHz(LOOP_MELODY[bar % LOOP_MELODY.length]),
      0.06,
      0.12,
      'sine',
      0.035,
      0.34,
    );
  }

  const noise = createNoise(0x51f15e);
  for (let index = 0; index < length; index += 1) {
    const time = index / rate;
    const swell = 0.55 + 0.45 * Math.sin((TWO_PI * time) / duration);
    const value = noise() * 0.0035 * swell;
    left[index] += value;
    right[index] += value * 0.8;
  }

  const channels = [left, right];
  normalizeChannels(channels, 0.7);
  applyEdgeFades(channels, rate);

  return { sampleRate: rate, length, duration: length / rate, channels };
}

export function reverseChannels(
  channels: readonly Float32Array[],
): Float32Array[] {
  return channels.map((channel) => {
    const reversed = new Float32Array(channel.length);
    for (let index = 0; index < channel.length; index += 1) {
      reversed[index] = channel[channel.length - 1 - index];
    }
    return reversed;
  });
}

export function reverseLoopData(data: SynthLoopData): SynthLoopData {
  const channels = reverseChannels(data.channels);
  return {
    sampleRate: data.sampleRate,
    length: data.length,
    duration: data.length / data.sampleRate,
    channels,
  };
}

const SFX_DURATIONS: Readonly<Record<SfxName, number>> = {
  jump: 0.17,
  land: 0.2,
  swap: 0.38,
  death: 0.48,
  spark: 0.34,
  door: 0.36,
  checkpoint: 0.3,
  goal: 0.72,
};

function renderClip(
  sampleRate: number,
  duration: number,
  fill: (time: number, progress: number, index: number) => number,
): Float32Array {
  const length = Math.max(1, Math.round(sampleRate * duration));
  const data = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    const progress = length <= 1 ? 0 : index / (length - 1);
    data[index] = fill(index / sampleRate, progress, index);
  }
  return data;
}

function finalizeClip(data: Float32Array, sampleRate: number): Float32Array {
  let peak = 0;
  for (let index = 0; index < data.length; index += 1) {
    peak = Math.max(peak, Math.abs(data[index]));
  }
  if (peak > 0) {
    const scale = 0.85 / peak;
    for (let index = 0; index < data.length; index += 1) {
      data[index] *= scale;
    }
  }
  applyEdgeFades([data], sampleRate);
  return data;
}

function tone(
  frequency: number,
  start: number,
  duration: number,
  amplitude: number,
  time: number,
  decay = 12,
): number {
  const local = time - start;
  if (local < 0 || local > duration) return 0;
  return (
    Math.sin(TWO_PI * frequency * local) *
    Math.exp(-decay * local) *
    amplitude
  );
}

/** Render one SFX clip as mono sample data; the engine wraps it in a buffer. */
export function renderSfxClip(
  name: SfxName,
  sampleRate: number = SYNTH_SAMPLE_RATE,
): Float32Array {
  const rate =
    Number.isFinite(sampleRate) && sampleRate > 0
      ? Math.round(sampleRate)
      : SYNTH_SAMPLE_RATE;
  const duration = SFX_DURATIONS[name] ?? 0.2;

  switch (name) {
    case 'jump': {
      let phase = 0;
      return finalizeClip(
        renderClip(rate, duration, (_time, progress) => {
          const hz = 300 + 520 * progress;
          phase += (TWO_PI * hz) / rate;
          const envelope =
            Math.min(1, progress / 0.04) * Math.exp(-4.5 * progress);
          return Math.sin(phase) * 0.6 * envelope;
        }),
        rate,
      );
    }
    case 'land': {
      const noise = createNoise(0x1a4d);
      let phase = 0;
      return finalizeClip(
        renderClip(rate, duration, (_time, progress) => {
          const hz = 90 - 30 * progress;
          phase += (TWO_PI * hz) / rate;
          const envelope =
            Math.min(1, progress / 0.02) * Math.exp(-7 * progress);
          return (Math.sin(phase) * 0.7 + noise() * 0.35) * envelope;
        }),
        rate,
      );
    }
    case 'swap': {
      // Whoosh plus a descending tape-stop tail so the swap reads in both
      // directions even though the same clip is reused.
      const noise = createNoise(0x5a9f);
      let phase = 0;
      return finalizeClip(
        renderClip(rate, duration, (_time, progress) => {
          const hz = 70 + 1100 * (1 - progress) ** 2;
          phase += (TWO_PI * hz) / rate;
          const tape = Math.sin(phase) * Math.exp(-2.5 * progress) * 0.55;
          const whooshEnvelope =
            Math.sin(Math.PI * Math.min(1, progress / 0.45)) *
            Math.exp(-4 * progress);
          return tape + noise() * whooshEnvelope * 0.45;
        }),
        rate,
      );
    }
    case 'death': {
      const noise = createNoise(0x7e11);
      let phase = 0;
      return finalizeClip(
        renderClip(rate, duration, (_time, progress) => {
          const hz = 260 * (1 - progress) ** 1.6 + 40;
          phase += (TWO_PI * hz) / rate;
          return (
            (Math.sin(phase) * 0.7 + noise() * 0.3) *
            Math.exp(-4.5 * progress)
          );
        }),
        rate,
      );
    }
    case 'spark': {
      return finalizeClip(
        renderClip(rate, duration, (time, progress) => {
          const first = progress < 0.45 ? Math.exp(-6 * progress) : 0;
          const second = progress >= 0.35 ? Math.exp(-6 * (progress - 0.35)) : 0;
          return (
            Math.sin(TWO_PI * 1046.5 * time) * 0.45 * first +
            Math.sin(TWO_PI * 1568 * time) * 0.3 * second
          );
        }),
        rate,
      );
    }
    case 'door': {
      const noise = createNoise(0x2c6b);
      let phase = 0;
      return finalizeClip(
        renderClip(rate, duration, (time, progress) => {
          const hz = 150 * (1 - progress) ** 1.4 + 55;
          phase += (TWO_PI * hz) / rate;
          const creak = 0.5 + 0.5 * Math.sin(TWO_PI * 7 * time);
          return (
            (Math.sin(phase) * 0.55 + noise() * 0.12 * creak) *
            Math.exp(-2.2 * progress)
          );
        }),
        rate,
      );
    }
    case 'checkpoint': {
      return finalizeClip(
        renderClip(rate, duration, (time) =>
          tone(659.25, 0, 0.18, 0.45, time) +
          tone(987.77, 0.11, 0.24, 0.4, time),
        ),
        rate,
      );
    }
    case 'goal': {
      return finalizeClip(
        renderClip(rate, duration, (time) =>
          tone(523.25, 0, 0.3, 0.38, time, 10) +
          tone(659.25, 0.11, 0.3, 0.36, time, 10) +
          tone(783.99, 0.22, 0.3, 0.34, time, 10) +
          tone(1046.5, 0.33, 0.34, 0.34, time, 8),
        ),
        rate,
      );
    }
    default:
      return new Float32Array(Math.max(1, Math.round(rate * duration)));
  }
}

export function renderSfxBank(
  sampleRate: number = SYNTH_SAMPLE_RATE,
): Record<SfxName, Float32Array> {
  const bank = {} as Record<SfxName, Float32Array>;
  for (const name of SFX_NAMES) {
    bank[name] = renderSfxClip(name, sampleRate);
  }
  return bank;
}

function createAudioBuffer(
  context: AudioContextLike,
  channels: readonly Float32Array[],
  sampleRate: number,
): AudioBufferLike {
  const length = channels[0]?.length ?? 1;
  const buffer = context.createBuffer(
    Math.max(1, channels.length),
    Math.max(1, length),
    sampleRate,
  );
  channels.forEach((channel, index) => {
    if (index >= buffer.numberOfChannels) return;
    const target = buffer.getChannelData(index);
    target.set(channel.subarray(0, target.length));
  });
  return buffer;
}

function sampleSlice(
  channels: readonly Float32Array[],
  channel: number,
  count: number,
): number[] {
  const data = channels[channel];
  if (!data) return [];
  const limit = Math.max(0, Math.min(Math.floor(count), data.length));
  return Array.from(data.subarray(0, limit));
}

export function createWebAudioContext(): AudioContextLike | null {
  const scope = globalThis as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  const Constructor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!Constructor) return null;
  try {
    return new Constructor() as unknown as AudioContextLike;
  } catch {
    return null;
  }
}

/**
 * WebAudio presentation layer. The synth loop and every SFX are rendered as
 * plain sample arrays at construction, the Night loop is the exact reverse of
 * the Day loop, and no source is started until `unlock()` runs from a user
 * gesture. Settings persist through the same SaveStore as the rest of the
 * shell, and nothing here fetches or decodes an external asset.
 */
export class AudioEngine {
  private contextValue: AudioContextLike | null;
  private readonly storage: SaveStore | null;
  private readonly bpm: number;
  private readonly beats: number;
  private sampleRateValue: number;
  private synthData: SynthLoopData;
  private nightData: SynthLoopData;
  private sfxData: Record<SfxName, Float32Array>;

  private masterGain: GainNodeLike | null = null;
  private dayBufferValue: AudioBufferLike | null = null;
  private nightBufferValue: AudioBufferLike | null = null;
  private sfxBuffers: Partial<Record<SfxName, AudioBufferLike>> = {};

  private loopSource: AudioBufferSourceLike | null = null;
  private stemSources: AudioBufferSourceLike[] = [];
  private stemGains: GainNodeLike[] = [];
  private loopStartTime = 0;
  private loopStartOffset = 0;

  private modeValue: AudioMode = 'day';
  private mutedValue: boolean;
  private volumeValue: number;
  private unlockedValue = false;
  private startedValue = false;
  private loopStartedValue = false;
  private sourcesStarted = 0;

  private lastSfxMap: Partial<Record<SfxName, SfxTrigger>> = {};
  private lastSfxSourceValue: AudioBufferSourceLike | null = null;
  private sfxLogValue: SfxTrigger[] = [];
  private readonly listeners = new Set<AudioStateListener>();

  constructor(options: AudioEngineOptions = {}) {
    this.contextValue = options.context ?? null;
    this.storage = options.storage ?? null;
    this.bpm = options.bpm ?? DEFAULT_BPM;
    this.beats = options.beats ?? DEFAULT_LOOP_BEATS;

    const stored = this.storage?.loadSettings() ?? defaultSettings();
    const settings: SettingsState = {
      ...defaultSettings(),
      ...stored,
      ...definedSettingsPatch(options.settings ?? {}),
    };
    this.mutedValue = settings.muted;
    this.volumeValue = clamp(settings.volume, 0, 1);
    this.sampleRateValue =
      this.contextValue?.sampleRate ?? options.sampleRate ?? SYNTH_SAMPLE_RATE;

    this.synthData = renderSynthLoop(this.sampleRateValue, {
      bpm: this.bpm,
      beats: this.beats,
    });
    this.nightData = reverseLoopData(this.synthData);
    this.sfxData = renderSfxBank(this.sampleRateValue);

    this.rebuildBuffers();
    if (this.contextValue) this.createMasterGain();
  }

  get context(): AudioContextLike | null {
    return this.contextValue;
  }

  get contextState(): string {
    return this.contextValue?.state ?? 'unavailable';
  }

  get isUnlocked(): boolean {
    return this.unlockedValue;
  }

  get unlocked(): boolean {
    return this.unlockedValue;
  }

  get isStarted(): boolean {
    return this.startedValue;
  }

  get started(): boolean {
    return this.startedValue;
  }

  get loopStarted(): boolean {
    return this.loopStartedValue;
  }

  get mode(): AudioMode {
    return this.modeValue;
  }

  get isDay(): boolean {
    return this.modeValue === 'day';
  }

  get isNight(): boolean {
    return this.modeValue === 'night';
  }

  get muted(): boolean {
    return this.mutedValue;
  }

  get enabled(): boolean {
    return !this.mutedValue;
  }

  get isMuted(): boolean {
    return this.mutedValue;
  }

  get volume(): number {
    return this.volumeValue;
  }

  get sampleRate(): number {
    return this.sampleRateValue;
  }

  get loopDuration(): number {
    return this.synthData.duration;
  }

  get loopSeconds(): number {
    return this.synthData.duration;
  }

  get dayBuffer(): AudioBufferLike | null {
    return this.dayBufferValue;
  }

  get nightBuffer(): AudioBufferLike | null {
    return this.nightBufferValue;
  }

  get dayLoopBuffer(): AudioBufferLike | null {
    return this.dayBufferValue;
  }

  get nightLoopBuffer(): AudioBufferLike | null {
    return this.nightBufferValue;
  }

  get reversedBuffer(): AudioBufferLike | null {
    return this.nightBufferValue;
  }

  /** Buffer currently wired into the looping music source. */
  get sourceBuffer(): AudioBufferLike | null {
    return this.loopSource?.buffer ?? null;
  }

  /** First 1000 Day samples, for probes that do not want a whole buffer. */
  get daySamples(): number[] {
    return this.getDaySamples(1000);
  }

  /** First 1000 reversed samples; index 0 is the last Day sample. */
  get nightSamples(): number[] {
    return this.getNightSamples(1000);
  }

  get currentLoopSource(): AudioBufferSourceLike | null {
    return this.loopSource;
  }

  get lastSfxSource(): AudioBufferSourceLike | null {
    return this.lastSfxSourceValue;
  }

  get lastSfx(): Partial<Record<SfxName, SfxTrigger>> {
    return { ...this.lastSfxMap };
  }

  get sfxLog(): readonly SfxTrigger[] {
    return this.sfxLogValue.slice();
  }

  get sourceStarts(): number {
    return this.sourcesStarted;
  }

  get dayLoopData(): SynthLoopData {
    return this.synthData;
  }

  get nightLoopData(): SynthLoopData {
    return this.nightData;
  }

  get settings(): AudioSettings {
    return { muted: this.mutedValue, volume: this.volumeValue };
  }

  subscribe(listener: AudioStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  attachContext(context: AudioContextLike): this {
    if (context === this.contextValue) return this;
    this.stopLoopSource();
    this.contextValue = context;
    const rate =
      Number.isFinite(context.sampleRate) && context.sampleRate > 0
        ? context.sampleRate
        : SYNTH_SAMPLE_RATE;
    if (rate !== this.sampleRateValue) {
      this.sampleRateValue = rate;
      this.synthData = renderSynthLoop(rate, {
        bpm: this.bpm,
        beats: this.beats,
      });
      this.nightData = reverseLoopData(this.synthData);
      this.sfxData = renderSfxBank(rate);
    }
    this.masterGain = null;
    this.rebuildBuffers();
    this.createMasterGain();
    if (this.unlockedValue) this.ensureLoop();
    this.notify();
    return this;
  }

  /**
   * Resume the context and start the loop. Call only from a user gesture so
   * autoplay policy and the "no audio before gesture" contract both hold.
   */
  unlock(): boolean {
    if (!this.contextValue) {
      const created = createWebAudioContext();
      if (created) this.attachContext(created);
    }
    const context = this.contextValue;
    if (!context) {
      this.notify();
      return false;
    }
    this.unlockedValue = true;
    // Unlocking is the gesture entry point, so it also marks audio as
    // wanted: callers that only unlock (no separate start) still get the loop.
    this.startedValue = true;
    if (context.state === 'suspended' || context.state === 'interrupted') {
      try {
        const resumed = context.resume?.();
        if (resumed && typeof resumed.catch === 'function') {
          void resumed.catch(() => undefined);
        }
      } catch {
        // A blocked resume leaves the context suspended; the next gesture retries.
      }
    }
    this.applyMasterGain();
    this.ensureLoop();
    this.notify();
    return true;
  }

  /** Mark audio as wanted; sources still wait for `unlock()` and a mute check. */
  start(): this {
    this.startedValue = true;
    this.ensureLoop();
    this.notify();
    return this;
  }

  stop(): this {
    this.startedValue = false;
    this.stopLoopSource();
    this.notify();
    return this;
  }

  toggleMode(options: { playSfx?: boolean } = {}): AudioMode {
    return this.setMode(this.modeValue === 'day' ? 'night' : 'day', options);
  }

  swap(options: { playSfx?: boolean } = {}): AudioMode {
    return this.toggleMode(options);
  }

  toNight(options: { playSfx?: boolean } = {}): AudioMode {
    return this.setMode('night', options);
  }

  toDay(options: { playSfx?: boolean } = {}): AudioMode {
    return this.setMode('day', options);
  }

  setMode(
    mode: AudioMode,
    options: { playSfx?: boolean } = {},
  ): AudioMode {
    const target: AudioMode = mode === 'night' ? 'night' : 'day';
    if (target === this.modeValue) return this.modeValue;

    const context = this.contextValue;
    const wasLooping = this.loopSource !== null;
    const now = context?.currentTime ?? 0;
    const offset = wasLooping ? this.currentLoopOffset(now) : 0;

    this.modeValue = target;
    if (wasLooping) {
      const nextOffset =
        this.loopDuration > 0 ? this.loopDuration - offset : 0;
      this.startLoopSource(now, nextOffset, target === 'day');
    }
    if (options.playSfx !== false) this.play('swap', now);
    this.notify();
    return this.modeValue;
  }

  handleSimEvent(event: SimEvent | string): void {
    if (event === 'SwappedNight') {
      this.setMode('night');
      return;
    }
    if (event === 'SwappedDay') {
      this.setMode('day');
      return;
    }
    const sfx = SIM_EVENT_SFX[event as SimEvent];
    if (sfx) this.play(sfx);
  }

  /** Aliases used by sim/render call sites. */
  handleEvent(event: SimEvent | string): void {
    this.handleSimEvent(event);
  }

  playEvent(event: SimEvent | string): void {
    this.handleSimEvent(event);
  }

  play(name: SfxName | string, when?: number): SfxTrigger | null {
    if (!isSfxName(name)) return null;
    const context = this.contextValue;
    if (!context || !this.unlockedValue || this.mutedValue) return null;
    const buffer = this.sfxBuffers[name];
    if (!buffer) return null;

    const requestedAt = context.currentTime;
    const startedAt = when ?? requestedAt;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(1, startedAt);
    source.connect(this.masterGain ?? context.destination);
    try {
      source.start(startedAt);
    } catch {
      return null;
    }

    const trigger: SfxTrigger = {
      name,
      requestedAt,
      startedAt,
      latencyMs: Math.max(0, (startedAt - requestedAt) * 1000),
      mode: this.modeValue,
    };
    this.lastSfxMap[name] = trigger;
    this.lastSfxSourceValue = source;
    this.sfxLogValue.push(trigger);
    if (this.sfxLogValue.length > SFX_HISTORY_LIMIT) this.sfxLogValue.shift();
    this.sourcesStarted += 1;
    this.notify();
    return trigger;
  }

  trigger(name: SfxName | string, when?: number): SfxTrigger | null {
    return this.play(name, when);
  }

  playSfx(name: SfxName | string, when?: number): SfxTrigger | null {
    return this.play(name, when);
  }

  setMuted(muted: boolean): this {
    const next = Boolean(muted);
    if (next === this.mutedValue) {
      this.persistSettings();
      this.notify();
      return this;
    }
    this.mutedValue = next;
    if (next) this.stopLoopSource();
    this.applyMasterGain();
    if (!next) this.ensureLoop();
    this.persistSettings();
    this.notify();
    return this;
  }

  toggleMuted(): boolean {
    this.setMuted(!this.mutedValue);
    return this.mutedValue;
  }

  setVolume(volume: number): this {
    this.volumeValue = clamp(
      Number.isFinite(volume) ? volume : 0,
      0,
      1,
    );
    this.applyMasterGain();
    this.persistSettings();
    this.notify();
    return this;
  }

  getDaySamples(count = 1000, channel = 0): number[] {
    return sampleSlice(this.synthData.channels, channel, count);
  }

  getNightSamples(count = 1000, channel = 0): number[] {
    return sampleSlice(this.nightData.channels, channel, count);
  }

  getSfxBuffer(name: SfxName | string): AudioBufferLike | null {
    return isSfxName(name) ? (this.sfxBuffers[name] ?? null) : null;
  }

  getSfxSamples(name: SfxName | string, count = 1000): number[] {
    return isSfxName(name)
      ? sampleSlice([this.sfxData[name]], 0, count)
      : [];
  }

  debugState(): AudioDebugState {
    return {
      contextState: this.contextState,
      unlocked: this.unlockedValue,
      started: this.startedValue,
      loopStarted: this.loopStartedValue,
      mode: this.modeValue,
      muted: this.mutedValue,
      volume: this.volumeValue,
      sampleRate: this.sampleRateValue,
      loopSamples: this.synthData.length,
      loopSeconds: this.synthData.duration,
      sfxNames: SFX_NAMES,
      lastSfx: { ...this.lastSfxMap },
      sfxLog: this.sfxLogValue.slice(),
      sourcesStarted: this.sourcesStarted,
      lastSwapLatencyMs: this.lastSfxMap.swap?.latencyMs ?? null,
      daySamples: this.getDaySamples(1000),
      nightSamples: this.getNightSamples(1000),
    };
  }

  debug(): AudioDebugState {
    return this.debugState();
  }

  snapshot(): AudioDebugState {
    return this.debugState();
  }

  private rebuildBuffers(): void {
    const context = this.contextValue;
    this.dayBufferValue = context
      ? createAudioBuffer(context, this.synthData.channels, this.sampleRateValue)
      : null;
    this.nightBufferValue = context
      ? createAudioBuffer(context, this.nightData.channels, this.sampleRateValue)
      : null;
    this.sfxBuffers = {};
    if (!context) return;
    for (const name of SFX_NAMES) {
      this.sfxBuffers[name] = createAudioBuffer(
        context,
        [this.sfxData[name]],
        this.sampleRateValue,
      );
    }
  }

  private createMasterGain(): void {
    const context = this.contextValue;
    if (!context) return;
    const gain = context.createGain();
    gain.gain.setValueAtTime(
      this.mutedValue ? 0 : this.volumeValue,
      context.currentTime,
    );
    gain.connect(context.destination);
    this.masterGain = gain;
  }

  private applyMasterGain(): void {
    const context = this.contextValue;
    const gain = this.masterGain;
    if (!context || !gain) return;
    const now = context.currentTime;
    gain.gain.cancelScheduledValues?.(now);
    gain.gain.setValueAtTime(this.mutedValue ? 0 : this.volumeValue, now);
  }

  private ensureLoop(): void {
    if (!this.startedValue || !this.unlockedValue || this.mutedValue) return;
    const context = this.contextValue;
    if (!context) return;
    if (!this.dayBufferValue || !this.nightBufferValue) return;
    if (this.loopSource) return;
    this.startLoopSource(context.currentTime, 0, false);
  }

  private currentLoopOffset(now: number): number {
    if (!this.loopSource || this.loopDuration <= 0) return 0;
    const rate = this.loopSource.playbackRate.value || 1;
    const elapsed = Math.max(0, now - this.loopStartTime) * rate;
    return modulo(this.loopStartOffset + elapsed, this.loopDuration);
  }

  private startLoopSource(
    now: number,
    offset: number,
    pitchSlip: boolean,
  ): void {
    const context = this.contextValue;
    const destination = this.masterGain ?? context?.destination ?? null;
    if (!context || !destination) return;
    const buffer =
      this.modeValue === 'night' ? this.nightBufferValue : this.dayBufferValue;
    if (!buffer) return;

    this.stopLoopSource(now);
    const start = Math.max(0, now);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.setValueAtTime(
      pitchSlip ? DAY_RETURN_PITCH : 1,
      start,
    );
    if (pitchSlip) {
      source.playbackRate.linearRampToValueAtTime(
        1,
        start + DAY_RETURN_SLIP_SECONDS,
      );
    }
    source.connect(destination);
    const loopOffset = modulo(offset, Math.max(buffer.duration, 0.001));
    try {
      source.start(start, loopOffset);
    } catch {
      return;
    }

    this.loopSource = source;
    this.loopStartTime = start;
    this.loopStartOffset = loopOffset;
    this.loopStartedValue = true;
    this.sourcesStarted += 1;
    this.startStemLayers(start, loopOffset);
    this.notify();
  }

  private stopLoopSource(when?: number): void {
    const source = this.loopSource;
    this.loopSource = null;
    this.loopStartedValue = false;
    if (source) {
      try {
        source.stop(when);
      } catch {
        // A source that never started or already ended is safe to ignore.
      }
    }
    this.stopStemLayers(when);
  }

  private startStemLayers(now: number, offset: number): void {
    const context = this.contextValue;
    const destination = this.masterGain ?? context?.destination ?? null;
    if (!context || !destination) return;
    for (const stem of stemsForMode(this.modeValue, getEmbeddedStems())) {
      if (stem.channels.length === 0 || stem.channels[0].length === 0) continue;
      const buffer = createAudioBuffer(context, stem.channels, stem.sampleRate);
      const gain = context.createGain();
      gain.gain.setValueAtTime(stem.gain ?? 0.5, now);
      gain.connect(destination);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.setValueAtTime(1, now);
      source.connect(gain);
      const stemOffset = modulo(
        offset + (stem.offsetSeconds ?? 0),
        Math.max(buffer.duration, 0.001),
      );
      try {
        source.start(now, stemOffset);
      } catch {
        continue;
      }
      this.stemSources.push(source);
      this.stemGains.push(gain);
      this.sourcesStarted += 1;
    }
  }

  private stopStemLayers(when?: number): void {
    for (const source of this.stemSources) {
      try {
        source.stop(when);
      } catch {
        // Already-stopped stems are harmless.
      }
    }
    for (const gain of this.stemGains) {
      gain.disconnect?.();
    }
    this.stemSources = [];
    this.stemGains = [];
  }

  private persistSettings(): void {
    this.storage?.saveSettings({
      muted: this.mutedValue,
      volume: this.volumeValue,
    });
  }

  private notify(): void {
    if (this.listeners.size === 0) return;
    const state = this.debugState();
    for (const listener of this.listeners) listener(state);
  }
}

export function createAudioEngine(options: AudioEngineOptions = {}): AudioEngine {
  return new AudioEngine(options);
}

export const AudioEngineClass = AudioEngine;
export const createEngine = createAudioEngine;
export const createAudio = createAudioEngine;

export default AudioEngine;
