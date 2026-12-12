import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { advanceAccumulator } from '../src/game/Loop.ts';
import { Sim } from '../src/sim/Sim.ts';
import type { LevelDef } from '../src/levels/types.ts';
import { SCRIPTED_LEVELS } from './scripted/index.ts';
import type { InputTape } from './scripted/tape.ts';

const DISPLAY_RATES = [30, 60, 144] as const;

/** Drive the fixed-step simulator from an accumulator at a display refresh rate. */
function runAtDisplayRate(
  level: LevelDef,
  tape: InputTape,
  refreshRate: number,
): Sim {
  const sim = new Sim(level);
  let accumulator = 0;
  let tick = 0;
  while (tick < tape.length) {
    const advance = advanceAccumulator(accumulator, 1 / refreshRate);
    accumulator = advance.accumulator;
    for (let step = 0; step < advance.ticks && tick < tape.length; step += 1) {
      sim.tick(tape[tick]);
      tick += 1;
    }
  }
  return sim;
}

function sourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    else if (entry.name.endsWith('.ts')) files.push(path);
  }
  return files;
}

for (const scripted of SCRIPTED_LEVELS) {
  test(`Level ${scripted.levelNumber} ${scripted.level.name} tape completes from spawn to goal`, () => {
    const { level, tape } = scripted;
    const sim = new Sim(level);
    assert.ok(tape.length > 0, 'the tape must contain at least one tick');
    assert.deepEqual(
      { x: sim.player.x, y: sim.player.y },
      level.spawn,
      'the replay starts at the authored spawn',
    );

    let goalTick = -1;
    for (let tick = 0; tick < tape.length; tick += 1) {
      if (sim.tick(tape[tick]).includes('GoalReached')) goalTick = tick + 1;
    }

    assert.equal(goalTick, tape.length, 'GoalReached lands on the final tape tick');
    assert.equal(sim.state.status, 'complete');
    assert.equal(sim.tickCount, tape.length);
    assert.equal(sim.state.persistent.timerTicks, tape.length);
    assert.equal(sim.state.persistent.deaths, 0, 'the tape finishes without dying');
  });
}

test('30, 60 and 144 Hz accumulator stepping produce the same final state', () => {
  for (const { levelNumber, level, tape } of SCRIPTED_LEVELS) {
    const runs = DISPLAY_RATES.map((refreshRate) => ({
      refreshRate,
      sim: runAtDisplayRate(level, tape, refreshRate),
    }));
    const baseline = runs[0];
    assert.equal(baseline.sim.state.status, 'complete');

    for (const run of runs.slice(1)) {
      assert.deepEqual(
        { x: run.sim.player.x, y: run.sim.player.y },
        { x: baseline.sim.player.x, y: baseline.sim.player.y },
        `Level ${levelNumber} player at ${run.refreshRate} Hz`,
      );
      assert.deepEqual(
        run.sim.state.world,
        baseline.sim.state.world,
        `Level ${levelNumber} world at ${run.refreshRate} Hz`,
      );
      assert.deepEqual(
        run.sim.state,
        baseline.sim.state,
        `Level ${levelNumber} full state at ${run.refreshRate} Hz`,
      );
    }
  }
});

test('src/sim and src/entities contain no ambient Math.random or wall-clock reads', () => {
  const matches: string[] = [];
  for (const directory of ['../src/sim', '../src/entities']) {
    for (const file of sourceFiles(fileURLToPath(new URL(directory, import.meta.url)))) {
      const lines = readFileSync(file, 'utf8').split('\n');
      for (let line = 0; line < lines.length; line += 1) {
        if (/Math\s*\.\s*random|Date\s*\.\s*now|performance\s*\.\s*now/.test(lines[line])) {
          matches.push(`${file}:${line + 1}`);
        }
      }
    }
  }
  assert.deepEqual(matches, [], 'simulation and entity code must use seeded RNG and fixed ticks only');
});
