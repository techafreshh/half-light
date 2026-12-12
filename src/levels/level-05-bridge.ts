import type { LevelDef } from './types.ts';

/**
 * Level 5 "The bridge".
 *
 * The spawn sits on the near end of a 34-tile span, so the collapse timer
 * starts on the first tick. After the two-second delay a running player is
 * still ~15 tiles from the far ground, well beyond jump range, while Night
 * restores the snapshots backward and keeps the span solid for the crossing.
 * A player who steps back onto the left ground can watch the collapse before
 * swapping.
 */
export const level05Bridge: LevelDef = {
  id: 'level-05-the-bridge',
  name: 'The bridge',
  spawn: { x: 4.5, y: 0.5 },
  goal: { x: 45, y: 0.9 },
  solids: [
    { x: -12, y: -1, width: 16, height: 1, mode: 'both' },
    { x: 38, y: -1, width: 12, height: 1, mode: 'both' },
  ],
  movers: [],
  crumbles: [
    {
      id: 'bridge',
      rect: { x: 4, y: -0.4, width: 34, height: 0.4 },
      collapseDelaySeconds: 2,
      mode: 'both',
    },
  ],
  enemies: [],
  emitters: [],
  sparks: [
    { x: 12, y: 2.2 },
    { x: 24, y: 2.2 },
    { x: 42, y: 1.9 },
  ],
  // At the spawn, as in Levels 1 and 6: the touch box must overlap the
  // player's opening box or the checkpoint can never activate.
  checkpoints: [{ x: 4.5, y: 0.5 }],
  // Mid-span assist checkpoint; its snapshot keeps the bridge intact there.
  assistCheckpoint: { x: 21, y: 0.5 },
  hints: [{ at: { x: 2, y: 2.2 }, text: 'SHIFT / X — rewind the bridge' }],
  narrativeAfter:
    'The dark remembers backward. Something down there is eating the rest.',
};

export const level5Bridge = level05Bridge;
export const LEVEL_05_BRIDGE = level05Bridge;
export const LEVEL_05_THE_BRIDGE = level05Bridge;
export default level05Bridge;
