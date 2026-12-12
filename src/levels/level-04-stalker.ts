import type { LevelDef } from './types.ts';

/**
 * Level 4 "The stalker".
 *
 * The stalker starts past the goal and walks the corridor toward the player in
 * Day at 2 tiles/s, so a straight run meets it head-on around x = 14.5 and
 * dies. Day's low overhang runs from x = -5 to 19 and caps the jump at 1.9
 * tiles of clearance: a player under it can never get their feet above the
 * stalker's 1-tile body, so the Day route cannot be jumped over either.
 *
 * In Night the overhang is gone and the stalker retraces its path back toward
 * its x = 20.3 start, past the goal at 16.5. The player swaps and runs behind
 * the retreating body; swapping anywhere in the first ~2 seconds of the run
 * leaves enough corridor for the goal to arrive before the chaser does. The
 * goal doorway keeps its lintel in both layers, so a jump at the threshold
 * enters the door instead of sailing over it into the retreating stalker.
 *
 * The ground is one full-width slab with no pits, so a missed swap is a cheap
 * respawn at the spawn checkpoint rather than a fall out of the level.
 */
export const level04Stalker: LevelDef = {
  id: 'level-04-the-stalker',
  name: 'The stalker',
  spawn: { x: -8, y: 0.5 },
  goal: { x: 16.5, y: 0.9 },
  solids: [
    { x: -12, y: -1, width: 40, height: 1, mode: 'both' },
    // Day's canopy: low enough that a jump under it cannot clear the stalker,
    // and absent in Night so the retreat can be followed at full jump height.
    { x: -5, y: 1.9, width: 24, height: 1.4, mode: 'day' },
    // A doorway lintel over the goal in both layers: a jump at the threshold
    // is capped into the door instead of sailing over the goal and into the
    // stalker on the far side.
    { x: 14.6, y: 1.9, width: 3.2, height: 1.4, mode: 'both' },
  ],
  movers: [],
  crumbles: [],
  enemies: [
    {
      id: 'stalker-a',
      path: [
        { x: 20.3, y: 0.5 },
        { x: -2.5, y: 0.5 },
      ],
      speedTilesPerSecond: 2,
      mode: 'both',
    },
  ],
  emitters: [],
  sparks: [
    { x: -6.4, y: 1.4 },
    // Under the canopy the jump apex is 0.5 tiles lower, so these two stay
    // collectable in Day and become easy pickups on the Night run.
    { x: 3, y: 1.2 },
    { x: 12.9, y: 1.2 },
  ],
  checkpoints: [{ x: -8, y: 0.5 }],
  // Mid-corridor assist checkpoint under the Day canopy.
  assistCheckpoint: { x: 4.5, y: 0.5 },
  hints: [
    { at: { x: -6.2, y: 2.4 }, text: 'SHIFT / X — let the stalker walk back' },
  ],
};

export const level4Stalker = level04Stalker;
export const LEVEL_04_STALKER = level04Stalker;
export const LEVEL_04_THE_STALKER = level04Stalker;
export default level04Stalker;
