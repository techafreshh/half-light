import type { LevelDef } from './types.ts';

/**
 * Level 10 "The finale".
 *
 * The only new rule is the one entity the rewind cannot touch: `chaser` lives
 * in persistent state, so Night restores the corridor around the player while
 * the black shape keeps walking forward. It starts just at the left edge of
 * the opening frame -- close enough to be seen over your shoulder, far enough
 * that a standing player survives the 120-Day/120-Night comparison (contact
 * lands at about tick 252) and is still caught well inside a ten-second tape.
 *
 * The route itself is intentionally flat and downhill-free: a running player
 * (9 tiles/s) outruns the chaser (2 tiles/s) and reaches the goal in about
 * seven seconds. There is no jump or swap gate, because the finale's lesson
 * is that neither layer can undo what is behind you -- the escape is simply
 * not stopping. Shelves above the run carry the three sparks and never block
 * the corridor, so a missed jump still leaves a clean floor route.
 */
export const level10Finale: LevelDef = {
  id: 'level-10-the-finale',
  name: 'The finale',
  spawn: { x: -8, y: 0.5 },
  goal: { x: 56, y: 0.9 },
  solids: [
    // One continuous floor: the chase is about forward speed, not pit recovery.
    { x: -46, y: -1, width: 122, height: 1, mode: 'both' },
    // High shelves for the optional sparks; their undersides stay above the
    // player's running and jumping line so the escape route is never gated.
    { x: 4, y: 2.6, width: 4, height: 0.35, mode: 'both' },
    { x: 24, y: 2.6, width: 4, height: 0.35, mode: 'both' },
    { x: 44, y: 2.6, width: 4, height: 0.35, mode: 'both' },
  ],
  movers: [],
  crumbles: [],
  enemies: [],
  emitters: [],
  chaser: {
    id: 'finale-chaser',
    // 9.35 tiles behind the spawn centre: visible at the view edge, and its
    // contact tick (~252) stays past the 240-tick Day+Night comparison.
    start: { x: -17.35, y: 1.2 },
    speedTilesPerSecond: 2,
    direction: 1,
  },
  sparks: [
    { x: 6, y: 3.3 },
    { x: 26, y: 3.3 },
    { x: 46, y: 3.3 },
  ],
  checkpoints: [
    { x: -8, y: 0.5 },
    { x: 24, y: 0.5 },
  ],
  // Assist checkpoint late in the escape corridor.
  assistCheckpoint: { x: 40, y: 0.5 },
  hints: [
    {
      at: { x: -6.4, y: 2.4 },
      text: "THE FINALE — it isn't in the past. SHIFT / X won't save you. RUN",
    },
  ],
};

export const level10TheFinale = level10Finale;
export const LEVEL_10_FINALE = level10Finale;
export const LEVEL_10_THE_FINALE = level10Finale;
export default level10Finale;
