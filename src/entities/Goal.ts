import type { LevelDef, Rect } from '../levels/types.ts';
import type { PlayerState, SimState } from '../sim/types.ts';
import { overlaps, playerAabb } from '../sim/World.ts';
import { openDoor } from './Door.ts';

/**
 * The renderer draws the goal as a 0.9 x 1.8 outlined rect centred on
 * `LevelDef.goal`; the hitbox must match that visual exactly.
 */
export const GOAL_WIDTH = 0.9;
export const GOAL_HEIGHT = 1.8;

/** Goal collision rect with the bottom-left origin authored level rects use. */
export function goalRect(level: Pick<LevelDef, 'goal'>): Rect {
  return {
    x: level.goal.x - GOAL_WIDTH / 2,
    y: level.goal.y - GOAL_HEIGHT / 2,
    width: GOAL_WIDTH,
    height: GOAL_HEIGHT,
  };
}

export function playerOverlapsGoal(
  player: PlayerState,
  level: Pick<LevelDef, 'goal'>,
): boolean {
  return overlaps(playerAabb(player), goalRect(level));
}

/**
 * Complete the level once the player reaches the door. Returns true only on
 * the transition, so a tick loop can emit the goal events exactly once.
 */
export function enterGoal(state: SimState, level: LevelDef): boolean {
  if (state.status !== 'playing') return false;
  if (!playerOverlapsGoal(state.persistent.player, level)) return false;
  state.status = 'complete';
  openDoor(state, level.id);
  return true;
}
