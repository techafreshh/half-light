import type { SimState } from '../sim/types.ts';

/**
 * Door ids are namespaced by level so a save file and the level module agree
 * on which door opened without sharing object identity.
 */
export function goalDoorId(levelId: string): string {
  return `goal-door:${levelId}`;
}

export function isDoorOpen(state: SimState, levelId: string): boolean {
  return state.persistent.openedDoors.includes(goalDoorId(levelId));
}

/** Open the level's goal door; true only on the tick that opened it. */
export function openDoor(state: SimState, levelId: string): boolean {
  const id = goalDoorId(levelId);
  if (state.persistent.openedDoors.includes(id)) return false;
  state.persistent.openedDoors.push(id);
  return true;
}
