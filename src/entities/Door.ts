import type { SimState } from '../sim/types.ts';

/**
 * Door ids are namespaced by level so a save file and the level module agree
 * on which door opened without sharing object identity.
 */
export function goalDoorId(levelId: string): string {
  return `goal-door:${levelId}`;
}

export function doorId(levelId: string): string {
  return goalDoorId(levelId);
}

export function isDoorOpen(
  state: SimState,
  levelId: string,
  doorName?: string,
): boolean {
  if (doorName !== undefined) {
    return state.persistent.openedDoors.includes(
      `${doorName}:${levelId}`,
    );
  }
  return state.persistent.openedDoors.includes(goalDoorId(levelId));
}

/** Open the level's goal door; true only on the tick that opened it. */
export function openDoor(
  state: SimState,
  levelId: string,
  doorName?: string,
): boolean {
  const id =
    doorName === undefined
      ? goalDoorId(levelId)
      : `${doorName}:${levelId}`;
  if (state.persistent.openedDoors.includes(id)) return false;
  state.persistent.openedDoors.push(id);
  return true;
}

/**
 * Open an already-namespaced door id (e.g. authored level doors). Kept apart
 * from `openDoor` so a level id can never be mistaken for a door id.
 */
export function openDoorById(state: SimState, id: string): boolean {
  if (state.persistent.openedDoors.includes(id)) return false;
  state.persistent.openedDoors.push(id);
  return true;
}

export function isDoorOpenById(state: SimState, id: string): boolean {
  return state.persistent.openedDoors.includes(id);
}

export const Door = {
  goalId: goalDoorId,
  id: doorId,
  isOpen: isDoorOpen,
  open: openDoor,
  openById: openDoorById,
  isOpenById: isDoorOpenById,
} as const;

export default Door;
