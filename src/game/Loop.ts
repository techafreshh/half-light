const FIXED_STEP_SECONDS = 1 / 60;
const MAX_FRAME_SECONDS = 0.25;

export interface LoopHandlers {
  /** Advance the simulation by exactly one fixed step. */
  tick(stepSeconds: number): void;
  /** Draw one frame; alpha is the fraction of a fixed step already simulated. */
  render(alpha: number): void;
  /** Called once at startup and whenever the canvas display size changes. */
  resize?(width: number, height: number, pixelRatio: number): void;
}

export interface LoopOptions {
  fixedStepSeconds?: number;
  maxFrameSeconds?: number;
}

export interface Loop {
  stop(): void;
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
    // Clamp long stalls (hidden tab, debugger) so catch-up cannot spiral.
    accumulator += Math.min((now - lastTime) / 1000, maxFrame);
    lastTime = now;
    while (accumulator >= fixedStep) {
      handlers.tick(fixedStep);
      accumulator -= fixedStep;
    }
    handlers.render(accumulator / fixedStep);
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
