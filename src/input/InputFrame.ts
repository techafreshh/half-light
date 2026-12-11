/** Horizontal intent for a single simulation tick. */
export type MoveAxis = -1 | 0 | 1;

/**
 * Keyboard state sampled once per fixed simulation tick. The sim never reads
 * the DOM directly, so a recorded frame list is a complete, replayable input.
 */
export interface InputFrame {
  move: MoveAxis;
  jumpPressed: boolean;
  jumpHeld: boolean;
  swapPressed: boolean;
}

/** Field order is the canonical serialization order for input tapes. */
export const INPUT_FRAME_FIELDS = [
  'move',
  'jumpPressed',
  'jumpHeld',
  'swapPressed',
] as const;

export const IDLE_INPUT_FRAME: Readonly<InputFrame> = Object.freeze({
  move: 0,
  jumpPressed: false,
  jumpHeld: false,
  swapPressed: false,
});

export function createInputFrame(
  overrides: Partial<InputFrame> = {},
): InputFrame {
  return { ...IDLE_INPUT_FRAME, ...overrides };
}

export function isInputFrame(value: unknown): value is InputFrame {
  if (typeof value !== 'object' || value === null) return false;
  const frame = value as Record<string, unknown>;
  return (
    (frame.move === -1 || frame.move === 0 || frame.move === 1) &&
    typeof frame.jumpPressed === 'boolean' &&
    typeof frame.jumpHeld === 'boolean' &&
    typeof frame.swapPressed === 'boolean'
  );
}

/** Runtime mirror for validators and JS probes; the interface stays canonical. */
export const InputFrame = {
  fields: INPUT_FRAME_FIELDS,
  is: isInputFrame,
} as const;
