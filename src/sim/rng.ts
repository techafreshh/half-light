/**
 * Deterministic mulberry32 PRNG. Gameplay may only use seeded randomness so a
 * recorded input tape reproduces exactly; the generator state can be captured
 * and restored alongside rewindable simulation state.
 */
export interface RandomSource {
  next(): number;
  nextFloat(): number;
  random(): number;
  nextUint32(): number;
  /** Integer in [0, maxExclusive), or [min, maxExclusive) with two arguments. */
  nextInt(first?: number, second?: number): number;
  range(min: number, maxExclusive: number): number;
  take(count: number): number[];
  seed(seed: number): void;
  snapshot(): number;
  restore(state: number): void;
  clone(): RandomSource;
}

const UINT32_RANGE = 0x100000000;

function coerceSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 0;
  return Math.trunc(seed) >>> 0;
}

export class Rng implements RandomSource {
  private state: number;

  constructor(seed = 1) {
    this.state = coerceSeed(seed);
  }

  static create(seed: number): Rng {
    return new Rng(seed);
  }

  /** Reseed in place, for callers that reuse one generator per run. */
  seed = (nextSeed: number): void => {
    this.state = coerceSeed(nextSeed);
  };

  reseed = (nextSeed: number): void => this.seed(nextSeed);

  /** Next value in [0, 1). */
  next = (): number => {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32_RANGE;
  };

  nextFloat = (): number => this.next();

  random = (): number => this.next();

  /** Next value as an unsigned 32-bit integer. */
  nextUint32 = (): number => Math.floor(this.next() * UINT32_RANGE) >>> 0;

  nextInt = (first = 1, second?: number): number => {
    const min = second === undefined ? 0 : Math.trunc(first);
    const span = Math.max(0, Math.trunc(second === undefined ? first : second) - min);
    return min + Math.floor(this.next() * span);
  };

  range = (min: number, maxExclusive: number): number =>
    this.nextInt(min, maxExclusive);

  take = (count: number): number[] => {
    const values: number[] = [];
    const total = Math.max(0, Math.trunc(count));
    for (let i = 0; i < total; i += 1) values.push(this.next());
    return values;
  };

  snapshot = (): number => this.state;

  restore = (state: number): void => {
    this.state = coerceSeed(state);
  };

  clone = (): Rng => {
    const copy = new Rng(0);
    copy.restore(this.state);
    return copy;
  };
}

/** Alias kept for readers who prefer the generator's name as the class name. */
export class SeededRng extends Rng {}

export const RNG = Rng;
export const SeededRandom = Rng;

/** A generator usable both as a zero-argument function and as a source object. */
export type RngSource = RandomSource & Rng & (() => number);

export function createRng(seed: number): RngSource {
  const source = new Rng(seed);
  const callable = (() => source.next()) as unknown as RngSource;
  // Callable sources are also Rng instances for instanceof checks.
  Object.setPrototypeOf(callable, Rng.prototype);
  Object.assign(callable, {
    next: source.next,
    nextFloat: source.nextFloat,
    random: source.random,
    nextUint32: source.nextUint32,
    nextInt: source.nextInt,
    range: source.range,
    take: source.take,
    seed: source.seed,
    reseed: source.reseed,
    snapshot: source.snapshot,
    restore: source.restore,
    clone: (): RngSource => createRng(source.snapshot()),
  });
  return callable;
}

export const makeRng = createRng;
export const seededRng = createRng;
export const createSeededRng = createRng;
export const seedRng = createRng;
export const rng = createRng;

/** Mulberry32 as a callable source, for callers that only need values. */
export function mulberry32(seed: number): RngSource {
  return createRng(seed);
}

export const seededRandom = mulberry32;

export default Rng;
