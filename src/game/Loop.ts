import { ASSIST_SPEED_SCALE, assistTimeScale } from './Game.ts';

export const TICK_RATE = 60;
export const FIXED_STEP_SECONDS = 1 / TICK_RATE;
export const FIXED_STEP = FIXED_STEP_SECONDS;
export const MAX_FRAME_SECONDS = 0.25;

export interface LoopHandlers {
  /** Advance the simulation by exactly one fixed step. */
  tick(stepSeconds: number): void;
  /**
   * Draw one frame; alpha is the fraction of a fixed step already simulated
   * and deltaSeconds is the wall time since the previous presented frame.
   */
  render(alpha: number, deltaSeconds: number): void;
  /** Called once at startup and whenever the canvas display size changes. */
  resize?(width: number, height: number, pixelRatio: number): void;
}

export interface LoopOptions {
  fixedStepSeconds?: number;
  maxFrameSeconds?: number;
  /**
   * Wall-clock multiplier. A function is re-read every frame so a live Assist
   * toggle takes effect on the next frame without rebuilding the loop.
   */
  timeScale?: number | (() => number);
  /** Shorthand for timeScale 0.75 while Assist starts enabled. */
  assist?: boolean;
}

/** Accept a scale, an Assist flag, or an options bag in the scale position. */
export type TimeScaleInput =
  | number
  | boolean
  | { timeScale?: number; assist?: boolean };

function resolveTimeScale(input?: TimeScaleInput): number {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? input : 1;
  }
  if (typeof input === 'boolean') return assistTimeScale(input);
  if (input && typeof input === 'object') {
    if (
      typeof input.timeScale === 'number' &&
      Number.isFinite(input.timeScale) &&
      input.timeScale >= 0
    ) {
      return input.timeScale;
    }
    return assistTimeScale(input.assist === true);
  }
  return 1;
}

function loopTimeScale(options: LoopOptions): number {
  const scale = options.timeScale;
  if (typeof scale === 'function') return resolveTimeScale(scale());
  if (scale !== undefined) return resolveTimeScale(scale);
  return assistTimeScale(options.assist === true);
}

export interface Loop {
  stop(): void;
}

export interface AccumulatorAdvance {
  ticks: number;
  accumulator: number;
  alpha: number;
}

/**
 * Consume wall-clock time in exact fixed steps. Long stalls are clamped so a
 * hidden tab or debugger pause cannot trigger an unbounded catch-up spiral.
 */
export function advanceAccumulator(
  accumulator: number,
  elapsedSeconds: number,
  fixedStepSeconds: number = FIXED_STEP_SECONDS,
  maxFrameSeconds: number = MAX_FRAME_SECONDS,
  timeScale: TimeScaleInput = 1,
): AccumulatorAdvance {
  const step = fixedStepSeconds > 0 ? fixedStepSeconds : FIXED_STEP_SECONDS;
  const scale = resolveTimeScale(timeScale);
  const elapsed =
    Math.min(Math.max(elapsedSeconds, 0), maxFrameSeconds) * scale;
  let remaining = accumulator + elapsed;
  let ticks = 0;
  while (remaining >= step) {
    remaining -= step;
    ticks += 1;
  }
  return {
    ticks,
    accumulator: remaining,
    alpha: remaining / step,
  };
}

/**
 * Fixed-timestep 60 Hz accumulator decoupled from rendering, per the PRD's
 * determinism requirement. Simulation work lands in `tick`; rendering never
 * feeds back into it.
 */
export function startLoop(
  canvas: HTMLCanvasElement,
  handlers: LoopHandlers,
  options: LoopOptions = {},
): Loop {
  const fixedStep = options.fixedStepSeconds ?? FIXED_STEP_SECONDS;
  const maxFrame = options.maxFrameSeconds ?? MAX_FRAME_SECONDS;
  const fixedTimeScale = options.timeScale;
  let running = true;
  let frameId = 0;
  let lastTime = performance.now();
  let accumulator = 0;

  const measure = (): void => {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    // Cap DPR at 2 so 4K laptop panels still hit the 60 fps budget.
    handlers.resize?.(width, height, Math.min(window.devicePixelRatio || 1, 2));
  };

  const frame = (now: number): void => {
    if (!running) return;
    frameId = requestAnimationFrame(frame);
    const elapsedSeconds = Math.min(
      Math.max((now - lastTime) / 1000, 0),
      maxFrame,
    );
    const advance = advanceAccumulator(
      accumulator,
      elapsedSeconds,
      fixedStep,
      maxFrame,
      typeof fixedTimeScale === 'function' ? fixedTimeScale() : loopTimeScale(options),
    );
    accumulator = advance.accumulator;
    lastTime = now;
    for (let i = 0; i < advance.ticks; i += 1) {
      handlers.tick(fixedStep);
    }
    handlers.render(advance.alpha, elapsedSeconds);
  };

  const resizeObserver =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
  if (resizeObserver) {
    resizeObserver.observe(canvas);
  } else {
    window.addEventListener('resize', measure);
  }
  measure();
  frameId = requestAnimationFrame(frame);

  return {
    stop(): void {
      if (!running) return;
      running = false;
      cancelAnimationFrame(frameId);
      resizeObserver?.disconnect();
      if (!resizeObserver) window.removeEventListener('resize', measure);
    },
  };
}

export function stopLoop(loop: Loop | null | undefined): void {
  loop?.stop();
}

export const ASSIST_ACCUMULATOR_SCALE = ASSIST_SPEED_SCALE;

/** Runtime mirror of the Loop contract; the interface above stays canonical. */
export const Loop = {
  start: startLoop,
  create: startLoop,
  TICK_RATE,
  FIXED_STEP_SECONDS,
  ASSIST_SPEED_SCALE,
  advanceAccumulator,
} as const;

export default startLoop;
