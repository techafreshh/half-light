import type { LevelDef } from './types.ts';

/**
 * Level 2 "Momentum".
 *
 * The sliding platform docks at the left shelf, then crosses the pit to the
 * right over the first half of its four-second (240-tick) cycle — fast enough
 * that by the time a run from spawn reaches the pit edge, the platform has
 * already slid out from under a Day jump arc. The intended line is: jump,
 * spend the apex on a Night swap, and the rewind retraces the platform back
 * under the arc while the player's velocity carries on unchanged. Landing on
 * the rewound platform, one more jump (or simply running off its right edge)
 * reaches the goal shelf; without the swap the arc falls short of both.
 *
 * The platform is wide and its top sits only slightly above the shelves, so a
 * slightly early or late swap still lands: the error a player sees is their
 * own jump timing, not the collision box.
 */
export const level02Momentum: LevelDef = {
  id: 'level-02-momentum',
  name: 'Momentum',
  spawn: { x: -7, y: 0.5 },
  goal: { x: 12, y: 0.5 },
  solids: [
    // Left starting shelf and the right landing shelf, with an open pit between
    // them: a missed platform falls out of the level and respawns the run.
    // No solid may be added under the pit span. `fallOutY` in src/sim/Sim.ts
    // puts the kill plane FALL_OUT_DEPTH (8) below the lowest solid, and a
    // floor deeper than the held-jump apex (3.2 tiles, `JUMP_APEX_TILES`)
    // under the shelf tops would both strand the player down there and drag
    // the derived kill plane below that floor.
    { x: -10, y: -1, width: 9, height: 1, mode: 'both' },
    { x: 5, y: -1, width: 11, height: 1, mode: 'both' },
    // Stop a rightward run after the goal instead of carrying it off-level.
    { x: 16, y: 0, width: 1, height: 4, mode: 'both' },
  ],
  movers: [
    {
      id: 'slide-a',
      rect: { x: -0.3, y: 0, width: 4.5, height: 0.4 },
      waypoints: [
        { x: -0.3, y: 0 },
        { x: 7, y: 0 },
      ],
      periodSeconds: 4,
      phaseSeconds: 0,
      mode: 'both',
    },
  ],
  crumbles: [],
  enemies: [],
  emitters: [],
  sparks: [
    { x: -4.5, y: 2.6 },
    { x: 2.4, y: 2.6 },
    { x: 10.5, y: 2.6 },
  ],
  checkpoints: [{ x: -7, y: 0.5 }],
  // Assist retry point at the pit edge, before the sliding-platform jump.
  assistCheckpoint: { x: -1.8, y: 0.5 },
  hints: [{ at: { x: -2, y: 1.6 }, text: 'Jump, then SHIFT / X in mid-air' }],
};

export const level2Momentum = level02Momentum;
export const LEVEL_02_MOMENTUM = level02Momentum;
export default level02Momentum;
