import type { LevelDef } from './types.ts';

/**
 * Level 9 "The knot".
 *
 * The mastery gate ties the three earlier world verbs together with no hint to
 * lean on. The run opens on the lift at the top of its shaft: Day carries it
 * down while the right-hand wall keeps the player aboard, and the wall ends at
 * the bottom so the run can step straight onto the lower floor. The lift's
 * upper wall is solid in both layers, so leaving it early is never an option.
 *
 * The lower floor ends at a crumbling span. Its 1.4 s fuse starts on first
 * contact and leaves only a tenth of a second of margin over the 1.3 s a
 * full-speed run needs to cross, so hesitation is fatal and a Night swap is
 * the safe way to keep the span solid. On the far side an enemy patrol walks
 * out of the goal stretch toward the player in Day. Night rewinds that patrol
 * back toward the goal, away from the run.
 *
 * There is one strict checkpoint at the spawn and no hints: the route is the
 * lesson. The shaft walls and lower floors bound the route, so a missed swap
 * hands the run back to the spawn checkpoint instead of stranding it.
 */
export const level09Knot: LevelDef = {
  id: 'level-09-the-knot',
  name: 'The knot',
  spawn: { x: 0.2, y: 8.9 },
  goal: { x: 32, y: 1.3 },
  solids: [
    // Shaft walls. Both rise well above a held jump from the lift top, so the
    // only way out is the lower gap; the right wall starts at y = 2.2 to give
    // the rider room to step off as the lift settles at the bottom.
    { x: -2, y: -1, width: 0.4, height: 18, mode: 'both' },
    { x: 2.4, y: 2.2, width: 0.4, height: 14, mode: 'both' },
    // Lower floor on each side of the crumbling span, both at y = 0.4 so the
    // lift, crumble and ground form one continuous walkable surface.
    { x: 2.4, y: -0.6, width: 8.6, height: 1, mode: 'both' },
    { x: 22, y: -0.6, width: 16, height: 1, mode: 'both' },
  ],
  movers: [
    {
      id: 'knot-lift',
      rect: { x: -1.6, y: 0, width: 4, height: 0.4 },
      waypoints: [
        { x: -1.6, y: 8 },
        { x: -1.6, y: 0 },
      ],
      periodSeconds: 8,
      phaseSeconds: 0,
      mode: 'both',
    },
  ],
  crumbles: [
    {
      id: 'knot-floor',
      rect: { x: 11, y: 0, width: 11, height: 0.4 },
      collapseDelaySeconds: 1.4,
      restoreDelaySeconds: 3,
      mode: 'both',
    },
  ],
  enemies: [
    {
      id: 'knot-patrol',
      path: [
        { x: 40, y: 0.9 },
        { x: 30, y: 0.9 },
      ],
      speedTilesPerSecond: 1.4,
      mode: 'both',
    },
  ],
  emitters: [],
  sparks: [
    { x: 0.2, y: 6.9 },
    { x: 16.5, y: 1.8 },
    { x: 28.5, y: 1.9 },
  ],
  checkpoints: [{ x: 0.2, y: 8.9 }],
  hints: [],
  narrativeAfter:
    "It isn't part of the past. It's what's left when the past is gone.",
};

export const level9Knot = level09Knot;
export const LEVEL_09_KNOT = level09Knot;
export const LEVEL_09_THE_KNOT = level09Knot;
export default level09Knot;
