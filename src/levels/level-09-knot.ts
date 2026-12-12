import type { LevelDef } from './types.ts';

/**
 * Level 9 "The knot".
 *
 * The mastery gate ties the three earlier world verbs together with no hint to
 * lean on. The player spawns on top of a lift at the head of a shaft. In Day
 * a day-only wall seals the shaft's right side above the lower floor, so the
 * only Day exit is the gap at the bottom: ride the lift down and step off.
 * That wall exists in no Night layer, so swapping mid-ride rewinds the lift
 * upward and the player can simply step off its side onto the floor below —
 * the shaft never becomes a trap in either layer.
 *
 * The floor ahead is a sixteen-tile crumbling span. At full run speed it
 * takes about 1.8 s to cross but the fuse is 1.4 s, so a Day crossing (even a
 * jumping one, since the countdown runs once armed) collapses underfoot
 * short of the far side. Night rewinds the span back to intact, so the
 * crossing belongs to the swapped layer.
 *
 * The far floor carries the patrol. It walks out of the goal stretch toward
 * the player in Day — past the door at x = 32 to x = 30 — and a day-only
 * canopy over that floor caps a jump at the patrol's own height, so Day
 * cannot hop it either. Night rewinds the patrol back toward x = 48, behind
 * the door, and the run slips in under its retreating body; a lintel over the
 * door in both layers keeps a jumping run from sailing over the threshold.
 * The patrol path is long (eighteen tiles, nearly thirteen seconds at its
 * speed) so its first leg still runs toward the player whenever a run swaps
 * to Night — the rewind then only ever sends it away from the door.
 *
 * There is one strict checkpoint at the spawn and no hints: the route is the
 * lesson. Every death hands the run back to that checkpoint with the lift,
 * span and patrol reset, so a missed swap is a retry, never a dead end.
 */
export const level09Knot: LevelDef = {
  id: 'level-09-the-knot',
  name: 'The knot',
  spawn: { x: 0.2, y: 8.9 },
  goal: { x: 32, y: 1.3 },
  solids: [
    // Shaft back wall, solid in both layers.
    { x: -2, y: -1, width: 0.4, height: 18, mode: 'both' },
    // Shaft gate: Day-only, from just above the lower floor to well above a
    // held jump anywhere in the shaft. Day riders exit through the gap under
    // it at the bottom; Night has no gate at all.
    { x: 2.4, y: 2.2, width: 0.4, height: 14.8, mode: 'day' },
    // Lower floor on each side of the crumbling span, both at y = 0.4 so the
    // lift, crumble and ground form one continuous walkable surface.
    { x: 2.4, y: -0.6, width: 8.6, height: 1, mode: 'both' },
    { x: 27, y: -0.6, width: 23, height: 1, mode: 'both' },
    // Day canopy over the patrol floor: a jump under it tops out below the
    // patrol's body, so the Day route cannot hop the enemy.
    { x: 27, y: 1.9, width: 23, height: 1.4, mode: 'day' },
    // Door lintel in both layers, capping a jump at the threshold into the
    // goal rect instead of sailing over it into the patrol.
    { x: 31.1, y: 2.2, width: 1.8, height: 1.2, mode: 'both' },
  ],
  movers: [
    {
      id: 'knot-lift',
      rect: { x: -1.6, y: 0, width: 4, height: 0.4 },
      waypoints: [
        { x: -1.6, y: 8 },
        { x: -1.6, y: 0 },
      ],
      periodSeconds: 6,
      phaseSeconds: 0,
      mode: 'both',
    },
  ],
  crumbles: [
    {
      id: 'knot-floor',
      rect: { x: 11, y: 0, width: 16, height: 0.4 },
      collapseDelaySeconds: 1.4,
      restoreDelaySeconds: 3,
      mode: 'both',
    },
  ],
  enemies: [
    {
      id: 'knot-patrol',
      path: [
        { x: 48, y: 0.9 },
        { x: 30, y: 0.9 },
      ],
      speedTilesPerSecond: 1.4,
      mode: 'both',
    },
  ],
  emitters: [],
  // The shaft spark hangs where a rider pressed to the gate passes it on
  // the way down; the other two sit on the span and the far floor.
  sparks: [
    { x: 2.2, y: 4.5 },
    { x: 19, y: 1.2 },
    { x: 28.5, y: 1.2 },
  ],
  checkpoints: [{ x: 0.2, y: 8.9 }],
  // Assist checkpoint on the far floor, after the crumble span and before the
  // patrol stretch; appended at runtime so the spawn checkpoint keeps index 0.
  assistCheckpoint: { x: 28.5, y: 0.9 },
  hints: [],
  narrativeAfter:
    "It isn't part of the past. It's what's left when the past is gone.",
};

export const level9Knot = level09Knot;
export const LEVEL_09_KNOT = level09Knot;
export const LEVEL_09_THE_KNOT = level09Knot;
export default level09Knot;
