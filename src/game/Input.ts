export type InputAction = 'left' | 'right' | 'jump' | 'swap';

/**
 * Map a keyboard event to game actions from whichever identity it carries.
 * Real keyboards set both `code` (physical position) and `key` (character),
 * but synthetic and CDP-dispatched events often provide only one of them —
 * a Shift press with an empty `code` must still swap, and an ArrowRight
 * delivered by `key` alone must still move.
 */
export function inputActionsForKey(code: string, key: string): InputAction[] {
  const actions = new Set<InputAction>();
  const letter = key.length === 1 ? key.toLowerCase() : '';

  if (
    code === 'ShiftLeft' ||
    code === 'ShiftRight' ||
    code === 'KeyX' ||
    key === 'Shift' ||
    letter === 'x'
  ) {
    actions.add('swap');
  }
  if (code === 'ArrowLeft' || code === 'KeyA' || key === 'ArrowLeft' || letter === 'a') {
    actions.add('left');
  }
  if (
    code === 'ArrowRight' ||
    code === 'KeyD' ||
    key === 'ArrowRight' ||
    letter === 'd'
  ) {
    actions.add('right');
  }
  if (
    code === 'Space' ||
    code === 'ArrowUp' ||
    code === 'KeyW' ||
    key === 'ArrowUp' ||
    key === ' ' ||
    key === 'Spacebar' ||
    letter === 'w'
  ) {
    actions.add('jump');
  }

  return [...actions];
}
