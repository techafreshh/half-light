import type { LevelDef } from './types.ts';

/**
 * Level 8 "The chain".
 *
 * A four-jump chasm crossing: three shrinking platforms, each guarded by a
 * wall that only exists in one layer. The intended line lands on a platform,
 * jumps before its 45-tick collapse, and swaps mid-air to erase the next wall:
 * Day -> Night at the first wall, Night -> Day at the second, Day -> Night at
 * the third. The last jump is a plain run to the far shelf.
 *
 * Each platform starts exactly where its wall ends and runs flush into the
 * next wall (or the far shelf), so the only void under a jump arc is the
 * one-tile wall footprint: a run that waits at the barrier and jumps late,
 * swaps well after the apex, or takes a short hop still lands on the next
 * platform instead of falling through a second gap. The seven-tile spacing
 * also keeps a held jump (about 4.5 tiles) from skipping a platform, so the
 * crossing always spends its three swaps in order.
 *
 * The platforms are all-mode crumbles so a stepped platform always drains its
 * integrity in Day, and the checkpoint at the chasm lip means a missed swap
 * costs one 60 ms freeze, not the run from spawn.
 */
export const level08Chain: LevelDef = {
  id: 'level-08-the-chain',
  name: 'The chain',
  spawn: { x: -4.5, y: 0.5 },
  goal: { x: 38, y: 0.9 },
  solids: [
    // Near shelf and far landing shelf; the chasm between them has no floor,
    // so `fallOutY` drops the kill plane far below every platform top.
    { x: -12, y: -1, width: 18, height: 1, mode: 'both' },
    { x: 27, y: -1, width: 19, height: 1, mode: 'both' },
    // Layer walls: each is taller than a held jump and ends where the next
    // platform begins, so the only way through is the matching mid-air swap
    // and the landing after it starts a single tile past the barrier face.
    { x: 6, y: -1, width: 1, height: 7, mode: 'day' },
    { x: 13, y: -1, width: 1, height: 7, mode: 'night' },
    { x: 20, y: -1, width: 1, height: 7, mode: 'day' },
    // Stops an overshoot after the goal instead of running off the far edge.
    { x: 44, y: 0, width: 2, height: 4, mode: 'both' },
  ],
  movers: [],
  crumbles: [
    // 0.75 s = 45 ticks: fast enough that standing still loses the platform,
    // slow enough that a jump taken as you land still clears the wall.
    {
      id: 'chain-1',
      rect: { x: 7, y: -0.4, width: 6, height: 0.4 },
      collapseDelaySeconds: 0.75,
      mode: 'both',
    },
    {
      id: 'chain-2',
      rect: { x: 14, y: -0.4, width: 6, height: 0.4 },
      collapseDelaySeconds: 0.75,
      mode: 'both',
    },
    {
      id: 'chain-3',
      rect: { x: 21, y: -0.4, width: 6, height: 0.4 },
      collapseDelaySeconds: 0.75,
      mode: 'both',
    },
  ],
  enemies: [],
  emitters: [],
  sparks: [
    { x: 10, y: 2.7 },
    { x: 17, y: 2.7 },
    { x: 24, y: 2.7 },
  ],
  // The spawn checkpoint activates on tick 0; the lip checkpoint is the
  // pre-chasm retry point once the run has walked the near shelf.
  checkpoints: [
    { x: -4.5, y: 0.5 },
    { x: 4.5, y: 0.5 },
  ],
  // Assist checkpoint on the middle platform, between the second and third swaps.
  assistCheckpoint: { x: 17, y: 0.5 },
  hints: [
    {
      at: { x: 0.5, y: 2.2 },
      text: 'THE CHAIN — three mid-air SHIFT / X swaps; each platform lasts 0.75s, so jump the moment you land',
    },
    {
      at: { x: 9.5, y: 2.4 },
      text: 'CHAIN 1/3 — jump, then SHIFT / X in mid-air at the Day wall',
    },
    {
      at: { x: 17.5, y: 2.4 },
      text: 'CHAIN 2/3 — jump, then SHIFT / X in mid-air at the Night wall',
    },
    {
      at: { x: 25.5, y: 2.4 },
      text: 'CHAIN 3/3 — jump, then SHIFT / X in mid-air at the Day wall',
    },
  ],
};

export const level8Chain = level08Chain;
export const LEVEL_08_CHAIN = level08Chain;
export const LEVEL_08_THE_CHAIN = level08Chain;
export default level08Chain;
