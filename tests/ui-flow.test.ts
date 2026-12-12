import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { level01Swap } from '../src/levels/index.ts';
import {
  DEFAULT_COMPLETE_NARRATIVE,
  LOCKED_NARRATIVE_LINES,
  createCompleteCardView,
  formatCompleteTime,
  narrativeAfterForLevel,
} from '../src/ui/CompleteCard.ts';
import {
  EPILOGUE_FINAL_LINE,
  EPILOGUE_SPARK_TOTAL,
  computeEpilogueTotals,
  epilogueSparks,
  epilogueTotals,
  formatEpilogueTime,
} from '../src/ui/Epilogue.ts';
import {
  LEVEL_GRID_SIZE,
  LEVEL_SPARK_TOTAL,
  buildLevelGridTiles,
  formatLevelTime,
  renderLevelGridMarkup,
  sparkCount,
  sparkCountLabel,
} from '../src/ui/LevelGrid.ts';
import {
  PAUSE_ACTIONS,
  pauseButtonLabel,
  pauseLabels,
  renderPauseMarkup,
} from '../src/ui/Pause.ts';

test('unlockedTo 3 locks tiles 4-10 and keeps stored sparks on tile 1', () => {
  const tiles = buildLevelGridTiles({
    progress: { unlockedTo: 3, completed: ['level-01-swap'] },
    sparks: { 'level-01-swap': 1 },
    best: {
      'level-01-swap': { timeMs: 42180, deaths: 4, assist: true },
    },
  });

  assert.equal(tiles.length, LEVEL_GRID_SIZE);
  assert.equal(LEVEL_GRID_SIZE, 10);
  assert.equal(tiles[0].locked, false);
  assert.equal(tiles[0].sparks, 1);
  assert.equal(tiles[0].sparksLabel, 'Sparks 1/3');
  assert.ok(tiles[0].sparksLabel.includes('1/3'));
  assert.equal(tiles[0].bestTimeMs, 42180);
  assert.equal(tiles[0].bestTimeLabel, 'Best 0:42.18');
  assert.equal(tiles[0].deaths, 4);
  assert.equal(tiles[0].deathsLabel, 'Deaths 4');
  assert.equal(tiles[0].assist, true);
  assert.equal(tiles[0].meta, 'Completed');

  for (const tile of tiles.slice(3)) {
    assert.equal(tile.locked, true, `level ${tile.level} must be locked`);
    assert.equal(tile.meta, 'Locked');
    assert.equal(tile.assist, false);
  }

  // Older saves used level-01 shorthand; the grid still resolves it.
  const shortKeys = buildLevelGridTiles({
    progress: { unlockedTo: 1, completed: ['level-01'] },
    sparks: { 'level-01': 1 },
    best: { '1': { timeMs: 1000, deaths: 1, assist: false } },
  });
  assert.equal(shortKeys[0].sparksLabel, 'Sparks 1/3');
  assert.equal(shortKeys[0].deathsLabel, 'Deaths 1');
  assert.equal(shortKeys[0].meta, 'Completed');
});

test('grid markup and formatting expose the lock, spark and PB contract', () => {
  const tiles = buildLevelGridTiles({
    progress: { unlockedTo: 3, completed: [] },
    sparks: { 'level-01-swap': 7, 'level-02-momentum': 3 },
  });
  const markup = renderLevelGridMarkup(tiles);

  assert.equal((markup.match(/class="level-tile"/g) ?? []).length, 10);
  assert.equal((markup.match(/data-locked="true"/g) ?? []).length, 7);
  assert.ok(markup.includes('Sparks 3/3'));
  assert.ok(markup.includes('Sparks 2/3'));
  assert.ok(markup.includes('Locked'));
  assert.equal(sparkCount(0b101), 2);
  assert.equal(sparkCount(0b111), 3);
  assert.equal(sparkCountLabel(2), '2/3');
  assert.equal(LEVEL_SPARK_TOTAL, 30);
  assert.equal(formatLevelTime(0), '0:00.00');
  assert.equal(formatLevelTime(65000), '1:05.00');
});

test('Level 1 complete card carries time, deaths, sparks and verbatim line', () => {
  const view = createCompleteCardView({
    timerTicks: 65 * 60,
    deaths: 2,
    sparks: 1,
    sparkTotal: level01Swap.sparks.length,
    narrativeAfter: level01Swap.narrativeAfter,
  });

  assert.equal(formatCompleteTime(65 * 60), '1:05');
  assert.equal(view.timeLabel, '1:05');
  assert.equal(view.deaths, 2);
  assert.equal(view.sparks, 1);
  assert.equal(view.sparkTotal, 3);
  assert.equal(view.sparksLabel, 'Sparks 1/3');
  assert.ok(view.statsLabel.includes('Time 1:05'));
  assert.ok(view.statsLabel.includes('Deaths 2'));
  assert.ok(view.statsLabel.includes('Sparks 1/3'));
  assert.equal(
    view.narrative,
    "The lamp went out a long time ago. You're what's left of it.",
  );
  assert.ok(view.narrative.includes('The lamp went out a long time ago.'));
  assert.equal(
    createCompleteCardView({ timerTicks: 0, deaths: 0, sparks: 0 }).narrative,
    DEFAULT_COMPLETE_NARRATIVE,
  );
  assert.equal(
    narrativeAfterForLevel('level-09-the-knot'),
    "It isn't part of the past. It's what's left when the past is gone.",
  );
  assert.equal(
    narrativeAfterForLevel('level-01-swap', 'authored wins'),
    'authored wins',
  );
  assert.equal(Object.keys(LOCKED_NARRATIVE_LINES).length, 3);
});

test('epilogue totals sum PB time/deaths and count sparks x/30', () => {
  const totals = epilogueTotals(
    {
      'level-01-swap': { timeMs: 42180, deaths: 4, assist: false },
      'level-02-momentum': { timeMs: 65020, deaths: 7, assist: true },
    },
    { 'level-01-swap': 1, 'level-02-momentum': 7 },
  );

  assert.equal(epilogueSparks({ a: 0b111, b: 0b010 }), 4);
  assert.equal(totals.timeMs, 107200);
  assert.equal(totals.timeLabel, '1:47');
  assert.equal(totals.deaths, 11);
  assert.equal(totals.sparks, 4);
  assert.equal(totals.sparksTotal, EPILOGUE_SPARK_TOTAL);
  assert.equal(totals.sparksLabel, 'Sparks 4/30');
  assert.ok(totals.totalsLabel.includes('4/30'));
  assert.equal(totals.line, EPILOGUE_FINAL_LINE);
  assert.equal(
    totals.line,
    "You were the last light of a small lamp. It's enough.",
  );
  assert.equal(
    computeEpilogueTotals({ best: {}, sparks: {} }).sparksLabel,
    'Sparks 0/30',
  );
  assert.equal(formatEpilogueTime(3_725_000), '1:02:05');
});

test('pause exposes every requested control and their toggle labels', () => {
  assert.deepEqual([...PAUSE_ACTIONS], [
    'resume',
    'restart',
    'ghost',
    'assist',
    'postfx',
    'quit',
  ]);
  assert.equal(pauseButtonLabel('ghost', { ghost: true }), 'Ghost: On');
  assert.equal(pauseButtonLabel('assist', { assist: false }), 'Assist: Off');
  assert.equal(pauseButtonLabel('postfx', { postFx: true }), 'Post FX: On');
  const labels = pauseLabels({ ghost: false, assist: true, postFx: false });
  assert.equal(labels.ghost, 'Ghost: Off');
  assert.equal(labels.assist, 'Assist: On');
  assert.equal(labels.resume, 'Resume');
  assert.equal(labels.restart, 'Restart');
  assert.equal(labels.quit, 'Quit');

  const markup = renderPauseMarkup({ ghost: true, assist: false });
  for (const word of ['Resume', 'Restart', 'Ghost', 'Assist', 'Post FX', 'Quit']) {
    assert.ok(markup.includes(word), `pause markup must include ${word}`);
  }
});

test('the shipped shell includes the pause toggles and epilogue totals slot', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('data-pause-action="ghost"'));
  assert.ok(html.includes('data-pause-action="assist"'));
  assert.ok(html.includes('data-pause-action="postfx"'));
  assert.ok(html.includes('data-game-action="ghost"'));
  assert.ok(html.includes('data-game-action="assist"'));
  assert.ok(html.includes('id="epilogue-totals"'));
  assert.ok(html.includes("You were the last light of a small lamp. It's enough."));
});

// A shell action hook with no consumer is a decoy: it invites a future handler
// to assume it is live and invites cleanup to delete the hook that actually
// works. Adding a shell hook means adding its owner here.
const SHELL_HOOK_OWNERS: Record<string, string> = {
  'audio-action': '../src/main.ts',
  'game-action': '../src/main.ts',
  'pause-action': '../src/ui/Pause.ts',
  'title-action': '../src/ui/Title.ts',
};

test('every action hook in the shipped shell is claimed by runtime code', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const shellHooks = new Set(
    [...html.matchAll(/\bdata-([a-z][a-z-]*-action)\b/g)].map((match) => match[1]),
  );
  assert.deepEqual([...shellHooks].sort(), Object.keys(SHELL_HOOK_OWNERS).sort());
  for (const [hook, owner] of Object.entries(SHELL_HOOK_OWNERS)) {
    const source = readFileSync(new URL(owner, import.meta.url), 'utf8');
    assert.ok(
      source.includes(`[data-${hook}]`) || source.includes(`[data-${hook}=`),
      `data-${hook} in index.html must be queried by ${owner}`,
    );
  }
});

test('every mute control keeps both its audio and click hooks', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const muteButtons = [...html.matchAll(/<button\b[^>]*>/g)]
    .map((match) => match[0])
    .filter((tag) => tag.includes('data-audio-action="mute"'));
  assert.equal(
    muteButtons.length,
    3,
    'the shipped shell has exactly three mute controls (title, HUD, pause)',
  );
  for (const tag of muteButtons) {
    assert.ok(
      tag.includes('data-game-action="mute"'),
      `mute control must keep its delegated click hook: ${tag.replace(/\s+/g, ' ')}`,
    );
  }
});
