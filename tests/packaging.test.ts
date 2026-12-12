import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  JAM_MAX_BYTES,
  createZip,
  extractZip,
  packageJam,
  readZip,
  validateDistFiles,
} from '../scripts/package-jam.mjs';
import { startStaticServer } from '../scripts/serve-dist.mjs';

function fixtureFiles() {
  return [
    {
      path: 'index.html',
      data: '<!doctype html><html><head><title>Half-Light</title>' +
        '<link rel="icon" href="/favicon.svg">' +
        '<script type="module" src="/assets/index.js"></script></head>' +
        '<body>Half-Light</body></html>',
    },
    { path: 'health', data: 'ok' },
    {
      path: 'favicon.svg',
      data: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    },
    { path: 'assets/index.js', data: 'console.log("Half-Light");' },
  ];
}

async function writeFixture(root: string) {
  for (const file of fixtureFiles()) {
    const path = join(root, file.path);
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, file.data);
  }
}

test('zip keeps index.html at the root and roundtrips every file', () => {
  const zip = createZip(fixtureFiles());
  const entries = readZip(zip);
  assert.deepEqual(
    entries.map((entry) => entry.name),
    ['index.html', 'health', 'favicon.svg', 'assets/index.js'],
  );
  for (const entry of entries) {
    const original = fixtureFiles().find((file) => file.path === entry.name);
    assert.equal(entry.data.toString('utf8'), original?.data);
  }
});

test('artifact validation enforces root entry, health, local assets and size', () => {
  const report = validateDistFiles(fixtureFiles(), { maxBytes: JAM_MAX_BYTES });
  assert.equal(report.files, 4);
  assert.ok(report.names.includes('index.html'));

  assert.throws(
    () =>
      validateDistFiles(
        fixtureFiles().filter((file) => file.path !== 'index.html'),
        { maxBytes: JAM_MAX_BYTES },
      ),
    /index\.html must be at the archive root/,
  );
  assert.throws(
    () =>
      validateDistFiles(
        fixtureFiles().map((file) =>
          file.path === 'health' ? { ...file, data: 'down' } : file,
        ),
        { maxBytes: JAM_MAX_BYTES },
      ),
    /health must contain exactly "ok"/,
  );
  assert.throws(
    () =>
      validateDistFiles(
        fixtureFiles().map((file) =>
          file.path === 'assets/index.js'
            ? { ...file, data: 'fetch("https://example.com/api")' }
            : file,
        ),
        { maxBytes: JAM_MAX_BYTES },
      ),
    /external URL/,
  );
  assert.throws(
    () =>
      validateDistFiles(
        fixtureFiles().map((file) =>
          file.path === 'index.html'
            ? { ...file, data: '<title>Half-Light</title><script src="/missing.js"></script>' }
            : file,
        ),
        { maxBytes: JAM_MAX_BYTES },
      ),
    /references a missing asset/,
  );
  assert.throws(
    () => validateDistFiles(fixtureFiles(), { maxBytes: 10 }),
    /over the 10-byte limit/,
  );
  assert.ok(JAM_MAX_BYTES <= 10 * 1024 * 1024);
});

test('relative asset references (sub-path jam hosting) validate', () => {
  const relativeFiles = fixtureFiles().map((file) =>
    file.path === 'index.html'
      ? {
          ...file,
          data:
            '<!doctype html><html><head><title>Half-Light</title>' +
            '<link rel="icon" href="./favicon.svg">' +
            '<script type="module" src="./assets/index.js"></script></head>' +
            '<body>Half-Light</body></html>',
        }
      : file,
  );
  const report = validateDistFiles(relativeFiles, {
    maxBytes: JAM_MAX_BYTES,
  });
  assert.equal(report.files, 4);

  assert.throws(
    () =>
      validateDistFiles(
        relativeFiles.map((file) =>
          file.path === 'index.html'
            ? {
                ...file,
                data: '<title>Half-Light</title><script src="./missing.js"></script>',
              }
            : file,
        ),
        { maxBytes: JAM_MAX_BYTES },
      ),
    /references a missing asset/,
  );
});

test('packageJam writes a sub-10MB zip that extracts with index at root', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'half-light-pack-'));
  try {
    const dist = join(directory, 'dist');
    await writeFixture(dist);
    const outFile = join(directory, 'jam.zip');
    const result = await packageJam({ distDir: dist, outFile, build: false });

    assert.equal(result.files, 4);
    assert.ok(result.bytes < JAM_MAX_BYTES);
    const zip = await readFile(outFile);
    const entries = readZip(zip);
    assert.equal(entries[0].name, 'index.html');

    const extracted = join(directory, 'served');
    await extractZip(zip, extracted);
    assert.equal(await readFile(join(extracted, 'health'), 'utf8'), 'ok');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('the packaged build serves /health and / as the jam host expects', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'half-light-serve-'));
  let server;
  try {
    await writeFixture(directory);
    server = await startStaticServer({
      root: directory,
      host: '127.0.0.1',
      port: 0,
    });

    const health = await fetch(`${server.url}health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(await health.text(), 'ok');

    const root = await fetch(server.url);
    assert.equal(root.status, 200);
    assert.match(await root.text(), /Half-Light/);

    const asset = await fetch(`${server.url}assets/index.js`);
    assert.equal(asset.status, 200);
    assert.match(await asset.text(), /Half-Light/);

    const missing = await fetch(`${server.url}assets/missing.js`);
    assert.equal(missing.status, 404);
  } finally {
    await server?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('jam copy and npm scripts name the artifact and offline controls', async () => {
  const packageJson = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url), 'utf8'),
  );
  assert.equal(packageJson.scripts['package:jam'], 'node scripts/package-jam.mjs');
  assert.equal(packageJson.scripts.package, packageJson.scripts['package:jam']);
  assert.match(packageJson.scripts['verify:jam'], /scripts\/verify-jam\.mjs/);
  assert.match(packageJson.scripts.ci, /verify:jam/);

  const copy = await readFile(new URL('../JAM.md', import.meta.url), 'utf8');
  assert.match(copy, /Day runs forward\. Night runs backward\./);
  assert.match(copy, /Shift/);
  assert.match(copy, /10 MB/);
  assert.match(copy, /half-light-jam\.zip/);
  assert.match(copy, /zero requests after the/);
});

test('source files import no runtime network APIs', async () => {
  const files = [
    'src/main.ts',
    'src/audio/AudioEngine.ts',
    'src/audio/stems.ts',
    'src/storage/SaveStore.ts',
  ];
  const banned = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|sendBeacon/;
  for (const file of files) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, banned, `${file} must stay offline`);
  }
});
