import type { LevelDef } from './types.ts';

/**
 * Level 6 "The cannon".
 *
 * A cannon at (-4.5, 4.5) fires one round per second to the right at 6 tiles/s
 * along the bullet lane at y = 4.5. Day records that flight; Night plays the
 * same rounds home. The lane is deliberately above the ground route so the
 * level is completable without threading every gap, while the lane itself stays
 * lethal in both layers.
 *
 * The niche spark sits in the lane at (2.7, 4.5). Only the Night-only ledge at
 * y = 2.0 is high enough to jump to it: a ground jump apexes 3.2 tiles above the
 * player's 0.5 spawn centre, while a jump from the ledge starts at 2.5 and
 * clears 4.5. That keeps the spark impossible in Day and reachable in Night,
 * which is the point of the level.
 *
 * Every solid below y = 1.6 is full-width in both layers, so a missed jump
 * never drops the player into a pit and a scripted run can always retry.
 */
export const level06Cannon: LevelDef = {
  id: 'level-06-the-cannon',
  name: 'The cannon',
  spawn: { x: -6.5, y: 0.5 },
  goal: { x: 13.5, y: 0.9 },
  solids: [
    { x: -8, y: -1, width: 24, height: 1, mode: 'both' },
    // Night's stepping stone into the bullet lane. Floating (1.6 clearance
    // under it) so a Night run on the ground passes beneath it untouched.
    { x: 0.6, y: 1.6, width: 4.2, height: 0.4, mode: 'night' },
  ],
  movers: [],
  crumbles: [],
  enemies: [],
  emitters: [
    {
      id: 'cannon-a',
      position: { x: -4.5, y: 4.5 },
      direction: { x: 1, y: 0 },
      fireIntervalTicks: 60,
      projectileSpeed: 6,
      mode: 'both',
    },
  ],
  sparks: [
    { x: 2.7, y: 4.5 },
    { x: -1.2, y: 2.6 },
    { x: 10.6, y: 2.6 },
  ],
  checkpoints: [{ x: -6.5, y: 0.5 }],
  // Mid-lane assist checkpoint on the ground route.
  assistCheckpoint: { x: 3, y: 0.5 },
  hints: [{ at: { x: -3.2, y: 3.2 }, text: 'THE CANNON — rewind the shot' }],
};

export const level6Cannon = level06Cannon;
export const LEVEL_06_CANNON = level06Cannon;
export const LEVEL_06_THE_CANNON = level06Cannon;
export default level06Cannon;
