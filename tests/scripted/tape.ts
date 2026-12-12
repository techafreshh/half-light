import { createInputFrame, type InputFrame } from '../../src/input/InputFrame.ts';

/** A complete recorded input sequence: index = fixed simulation tick. */
export type InputTape = InputFrame[];

/** One run-length encoded block; the frame is completed with idle defaults. */
export type TapeSegment = readonly [
  ticks: number,
  frame: Partial<InputFrame>,
];

/**
 * Expand the compact authored segments into one frame per tick. Keeping the
 * source segments small makes a tape reviewable without hiding the exact
 * per-tick input the replay receives.
 */
export function expandTape(segments: readonly TapeSegment[]): InputTape {
  const tape: InputTape = [];
  for (const [ticks, frame] of segments) {
    if (!Number.isInteger(ticks) || ticks < 0) {
      throw new RangeError('tape segment length must be a non-negative integer');
    }
    const fullFrame = createInputFrame(frame);
    for (let tick = 0; tick < ticks; tick += 1) tape.push({ ...fullFrame });
  }
  return tape;
}
