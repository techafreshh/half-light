import type { LevelDef } from './types.ts';

/**
 * Level 7 "The window".
 *
 * The spawn and the goal are about 105 tiles apart, and a six-tile Day-only gate
 * stands at x = 54. A running player reaches it after about six seconds, so
 * by the time the route stops the oldest history is already inside the last
 * second of the 6 s window. Night removes the gate and lets the same long
 * corridor carry the run to the door; the shutter-to-door leg takes roughly
 * 340 ticks, so the return spends comfortably more than 300 ticks of history
 * however promptly the swap happens after the Day run stops, and the trails
 * along the way arrive at the red warning first.
 *
 * The accessible route is deliberately flat: the mover, crumble and enemy sit
 * above the floor as the long sightline's moving silhouettes, so a missed
 * swap never drops the run into a pit and a scripted tape can always retry.
 * The mover patrols the sightline just before the shutter (its far edge
 * stops short of the gate), so its trail is still in frame -- and visibly
 * red -- when the player waits at the shutter through the Night floor. The
 * enemy's high lane runs over the door stretch for the same reason at the
 * far end: by the time a Night return has spent 300+ ticks, the player is
 * under the door with the oldest, reddest enemy trail still in frame.
 */
export const level07Window: LevelDef = {
  id: 'level-07-the-window',
  name: 'The window',
  spawn: { x: 0, y: 0.5 },
  goal: { x: 105.15, y: 0.9 },
  solids: [
    { x: -10, y: -1, width: 130, height: 1, mode: 'both' },
    // The window's shutter: solid all Day, absent in Night. Six tiles tall so
    // a jump apex of 3.2 can never climb it and the Day route has to wait.
    { x: 54, y: 0, width: 2, height: 6, mode: 'day' },
    // Optional high shelves: the crumble spark's landing and the Night spark
    // ledge, both clear of the floor route's one-tile player height.
    { x: 70, y: 3.5, width: 8, height: 0.4, mode: 'both' },
    { x: 88, y: 2.2, width: 6, height: 0.4, mode: 'night' },
  ],
  movers: [
    {
      id: 'window-ferry',
      rect: { x: 44, y: 2.4, width: 3, height: 0.35 },
      waypoints: [
        { x: 44, y: 2.4 },
        { x: 50, y: 2.4 },
      ],
      periodSeconds: 8,
      phaseSeconds: 0,
      mode: 'both',
    },
  ],
  crumbles: [
    {
      id: 'window-sill',
      rect: { x: 8, y: 1.8, width: 6, height: 0.35 },
      collapseDelaySeconds: 1.5,
      restoreDelaySeconds: 3,
      mode: 'both',
    },
  ],
  enemies: [
    {
      id: 'window-stalker',
      path: [
        { x: 97, y: 4.8 },
        { x: 119, y: 4.8 },
      ],
      speedTilesPerSecond: 2,
      mode: 'both',
    },
  ],
  emitters: [],
  sparks: [
    { x: 11, y: 2.9 },
    { x: 25, y: 3.5 },
    { x: 91, y: 3.2 },
  ],
  checkpoints: [{ x: 0, y: 0.5 }],
  // Assist checkpoint at the shutter, the long run's only stop.
  assistCheckpoint: { x: 52.5, y: 0.5 },
  hints: [
    {
      at: { x: 44, y: 2.2 },
      text: 'THE WINDOW — history ages mint to red after 6s. SHIFT / X to rewind',
    },
  ],
};

export const level7Window = level07Window;
export const LEVEL_07_WINDOW = level07Window;
export const LEVEL_07_THE_WINDOW = level07Window;
export default level07Window;
