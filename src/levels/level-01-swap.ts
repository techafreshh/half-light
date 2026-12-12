import type { LevelDef } from './types.ts';

/**
 * Level 1 "Swap".
 *
 * Day blocks the run at a day-only wall; in Night that wall is gone and two
 * night-only steps lead up to the both-mode goal platform. The climb has no
 * pits and no floating ceilings over the ground path, so a missed jump always
 * leaves the player able to retry from below instead of trapping them.
 *
 * Heights are chosen against the held-jump apex (3.2 tiles): the platform top
 * at 3.6 is unreachable from the ground, each stair rise is 1.5/1.1/1.0, and
 * every stair top is also climbable from the ground where the geometry allows
 * a retry (2.6 < 3.2).
 */
export const level01Swap: LevelDef = {
  id: 'level-01-swap',
  name: 'Swap',
  spawn: { x: -4.5, y: 0.5 },
  goal: { x: 11.6, y: 4.5 },
  solids: [
    { x: -8, y: -1, width: 26, height: 1, mode: 'both' },
    // Day's blocker: too tall to jump, so the ground route ends at x ~ 4.05.
    { x: 4.4, y: 0, width: 1, height: 4.5, mode: 'day' },
    // Night's stair: first step, then the ledge, then the goal platform.
    { x: 4.5, y: 0, width: 2.6, height: 1.5, mode: 'night' },
    { x: 7.8, y: 0, width: 2.6, height: 2.6, mode: 'night' },
    { x: 10.4, y: 0, width: 3.2, height: 3.6, mode: 'both' },
    // Stops a run that overshoots the platform before it reaches the ground edge.
    { x: 13.6, y: 0, width: 1.2, height: 4.5, mode: 'both' },
  ],
  movers: [],
  crumbles: [],
  enemies: [],
  emitters: [],
  sparks: [
    { x: 0, y: 2.9 },
    { x: 5.8, y: 2.15 },
    { x: 9.1, y: 3.25 },
  ],
  checkpoints: [{ x: -4.5, y: 0.5 }],
  // Mid-route assist checkpoint before the Day wall.
  assistCheckpoint: { x: 1, y: 0.5 },
  hints: [{ at: { x: 3.4, y: 2.2 }, text: 'SHIFT / X — swap' }],
  narrativeAfter: "The lamp went out a long time ago. You're what's left of it.",
};

export const level1Swap = level01Swap;
export const LEVEL_01_SWAP = level01Swap;
export default level01Swap;
