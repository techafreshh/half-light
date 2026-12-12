import type { LevelDef } from './types.ts';

/**
 * Level 3 "The elevator".
 *
 * The player starts on a lift at the top of a shaft. In Day the lift descends
 * at 2 tiles/s and a day-only blocker seals the right-hand exit, so the only
 * way through the level is to ride it down. Night rewinds the lift back up
 * with the player still standing on it; the blocker does not exist in Night,
 * so once the lift returns to the top the player can step right onto the goal
 * platform. A lower wall stays solid in both layers to keep a rider aboard
 * while the lift is below the exit.
 *
 * The descent is six tiles over three seconds, giving the authored 2 tiles/s
 * acceptance speed with a six-second round trip.
 */
export const level03Elevator: LevelDef = {
  id: 'level-03-the-elevator',
  name: 'The elevator',
  spawn: { x: 1, y: 8.9 },
  goal: { x: 6, y: 8.5 },
  solids: [
    // Shaft walls. The right wall's top is flush with the exit platform; the
    // day-only section above it is what makes the exit Night-only.
    { x: -1.4, y: -1, width: 0.4, height: 15, mode: 'both' },
    { x: 3, y: -1, width: 0.4, height: 9, mode: 'both' },
    { x: 3, y: 8, width: 0.4, height: 6, mode: 'day' },
    // Top exit platform and an end wall after the goal.
    { x: 3, y: 7.6, width: 9, height: 0.4, mode: 'both' },
    { x: 12, y: 7.6, width: 0.8, height: 4.4, mode: 'both' },
    // Shaft floor: a missed step lands here instead of falling out.
    { x: -1.4, y: 1.6, width: 4.8, height: 0.4, mode: 'both' },
  ],
  movers: [
    {
      id: 'elevator',
      rect: { x: -1, y: 2, width: 4, height: 0.4 },
      waypoints: [
        { x: -1, y: 8 },
        { x: -1, y: 2 },
      ],
      periodSeconds: 6,
      phaseSeconds: 0,
      mode: 'both',
    },
  ],
  crumbles: [],
  enemies: [],
  emitters: [],
  sparks: [
    { x: 1, y: 6 },
    { x: 1, y: 4 },
    { x: 10, y: 9.4 },
  ],
  checkpoints: [{ x: 1, y: 8.9 }],
  // Assist checkpoint on the top exit platform, after the Night ride back up.
  assistCheckpoint: { x: 5.5, y: 8.5 },
  hints: [{ at: { x: 0, y: 10.2 }, text: 'Ride down, then SHIFT / X back up' }],
};

export const level3Elevator = level03Elevator;
export const LEVEL_03_ELEVATOR = level03Elevator;
export const LEVEL_03_THE_ELEVATOR = level03Elevator;
export default level03Elevator;
