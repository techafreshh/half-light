/**
 * Acceptance check for the shipped artifact: package the production build,
 * reopen the zip, serve its extracted contents over plain HTTP, and replay
 * every authored level tape. This is deliberately black-box-ish: it only uses
 * bytes that would be uploaded to the jam.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  JAM_MAX_BYTES,
  REPO_ROOT,
  extractZip,
  packageJam,
  readZip,
} from './package-jam.mjs';
import { startStaticServer } from './serve-dist.mjs';
import { SCRIPTED_LEVELS } from '../tests/scripted/index.ts';
import { Sim } from '../src/sim/Sim.ts';

const NETWORK_CALL = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bEventSource\b/,
  /\bnavigator\.sendBeacon\b/,
  /\bnew\s+Image\s*\(/,
];

async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(path)));
    else if (entry.isFile() && entry.name.endsWith('.ts')) files.push(path);
  }
  return files;
}

async function assertOfflineSource() {
  const offenders = [];
  for (const file of await sourceFiles(resolve(REPO_ROOT, 'src'))) {
    const source = await readFile(file, 'utf8');
    if (NETWORK_CALL.some((pattern) => pattern.test(source))) {
      offenders.push(file.slice(REPO_ROOT.length + 1));
    }
  }
  assert.deepEqual(
    offenders,
    [],
    'the game source must not make runtime network calls',
  );
}

function localAssetReferences(html) {
  const references = [];
  for (const match of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
    const reference = match[1];
    if (
      reference.startsWith('#') ||
      reference.startsWith('data:') ||
      reference.startsWith('mailto:') ||
      /^https?:|^\/\//i.test(reference)
    ) {
      continue;
    }
    references.push(reference);
  }
  return references;
}

function parseArgs(argv) {
  const options = { build: true };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--no-build') options.build = false;
    else if (argument === '--dist') options.distDir = argv[++index];
    else if (argument === '--out') options.outFile = argv[++index];
    else if (argument === '--max-bytes') {
      options.maxBytes = Number.parseInt(argv[++index], 10);
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const maxBytes = options.maxBytes ?? JAM_MAX_BYTES;
  const artifact = await packageJam({
    build: options.build,
    distDir: options.distDir,
    outFile: options.outFile,
    maxBytes,
  });
  assert.ok(artifact.bytes < maxBytes, 'the zip itself stays under the size cap');

  const zip = await readFile(artifact.outFile);
  const entries = readZip(zip);
  const index = entries.find((entry) => entry.name === 'index.html');
  assert.ok(index, 'index.html must be at the zip root');
  const html = index.data.toString('utf8');
  assert.match(html, /Half-Light/i, 'the shipped page names the game');

  const directory = await mkdtemp(join(tmpdir(), 'half-light-jam-'));
  let server;
  try {
    await extractZip(zip, directory);
    server = await startStaticServer({
      root: directory,
      host: '127.0.0.1',
      port: 0,
    });

    const health = await fetch(`${server.url}health`);
    assert.equal(health.status, 200, 'GET /health must return 200');
    assert.equal((await health.text()).trim(), 'ok', 'GET /health returns ok');

    const root = await fetch(server.url);
    assert.equal(root.status, 200, 'GET / must return 200');
    const page = await root.text();
    assert.match(page, /Half-Light/i, 'GET / contains Half-Light');

    for (const reference of localAssetReferences(page)) {
      const asset = await fetch(new URL(reference, server.url));
      assert.equal(
        asset.status,
        200,
        `shipped asset ${reference} must be served from the zip`,
      );
    }

    await assertOfflineSource();

    let completed = 0;
    for (const scripted of SCRIPTED_LEVELS) {
      const sim = new Sim(scripted.level);
      const events = [];
      for (const frame of scripted.tape) {
        events.push(...sim.tick(frame));
        if (events.includes('GoalReached')) break;
      }
      assert.ok(
        events.includes('GoalReached'),
        `Level ${scripted.levelNumber} ${scripted.level.name} tape must reach the goal`,
      );
      assert.equal(sim.state.status, 'complete');
      if (scripted.levelNumber === SCRIPTED_LEVELS.length) {
        assert.ok(
          events.includes('ChaserEscaped'),
          'the finale tape must escape the un-rewindable chaser',
        );
      }
      completed += 1;
    }
    assert.equal(completed, 10, 'all ten level tapes must complete');

    console.log(
      `Jam artifact verified: ${artifact.files} files, ` +
        `${artifact.totalBytes} bytes payload, ${artifact.bytes} byte zip`,
    );
    console.log(`  index.html at root: yes`);
    console.log(`  GET /health: 200 ok`);
    console.log(`  GET /: 200 Half-Light`);
    console.log(`  level tapes reaching GoalReached: ${completed}/10`);
    console.log(`  runtime network calls in src: none`);
  } finally {
    await server?.close();
    await rm(directory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
