/**
 * Build the OpenGame jam artifact: a self-contained static zip whose root is
 * the Vite build output. The zip is written with Node's zlib so packaging has
 * no external tool dependency and produces the same bytes for the same files.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

export const JAM_MAX_BYTES = 10 * 1024 * 1024;
export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const DEFAULT_DIST_DIR = resolve(REPO_ROOT, 'dist');
export const DEFAULT_ARTIFACT = resolve(
  REPO_ROOT,
  'artifacts',
  'half-light-jam.zip',
);

const LOCAL_FILE_HEADER = 0x04034b50;
const CENTRAL_FILE_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
// DOS timestamp for 1980-01-01 00:00. A fixed timestamp keeps the artifact
// reproducible instead of changing with the checkout's file mtimes.
const DOS_TIME = 0;
const DOS_DATE = 0x0021;
const UTF8_FLAG = 0x0800;
const FILE_MODE = 0o100644;

const ALLOWED_EXTERNAL_URL =
  /^https?:\/\/(?:www\.)?w3\.org\/(?:1999\/xhtml|2000\/svg|XML\/1998\/namespace)$/;

let crcTable;

function crc32(buffer) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1) {
      let value = index;
      for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }
      crcTable[index] = value >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipName(entry) {
  return String(entry.path ?? entry.name).replace(/\\/g, '/');
}

function sortEntries(entries) {
  const rank = (name) => {
    if (name === 'index.html') return 0;
    if (name === 'health') return 1;
    if (name === 'favicon.svg') return 2;
    return 3;
  };
  return [...entries].sort((left, right) => {
    const leftName = zipName(left);
    const rightName = zipName(right);
    return rank(leftName) - rank(rightName) || leftName.localeCompare(rightName);
  });
}

function textOf(entry) {
  return Buffer.isBuffer(entry.data)
    ? entry.data.toString('utf8')
    : String(entry.data ?? '');
}

function extensionOf(name) {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

async function walk(root, directory = root) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(root, absolute)));
    } else if (entry.isFile()) {
      files.push({
        path: relative(root, absolute).split(sep).join('/'),
        data: await readFile(absolute),
      });
    }
  }
  return files;
}

export async function collectDistFiles(distDir = DEFAULT_DIST_DIR) {
  const absolute = resolve(distDir);
  try {
    return sortEntries(await walk(absolute));
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      throw new Error(
        `No production build at ${absolute}. Run "npm run build" first.`,
      );
    }
    throw error;
  }
}

/**
 * Validate the files that will be shipped. This runs against both the dist
 * folder and the zip entries, so a broken archive cannot hide a broken build.
 */
export function validateDistFiles(files, options = {}) {
  const maxBytes = options.maxBytes ?? JAM_MAX_BYTES;
  const entries = new Map(
    sortEntries(files).map((file) => [zipName(file), file]),
  );
  const problems = [];
  const indexEntry = entries.get('index.html');
  const healthEntry = entries.get('health');

  if (!indexEntry) problems.push('index.html must be at the archive root');
  if (!healthEntry) problems.push('health must be at the archive root');
  else if (textOf(healthEntry).trim() !== 'ok') {
    problems.push('health must contain exactly "ok"');
  }

  const indexHtml = indexEntry ? textOf(indexEntry) : '';
  if (indexEntry && !/Half-Light/i.test(indexHtml)) {
    problems.push('index.html must contain the Half-Light title');
  }

  for (const match of indexHtml.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
    const reference = match[1];
    // The title screen's own anchors and inline data are not network loads.
    if (
      reference.startsWith('#') ||
      reference.startsWith('data:') ||
      reference.startsWith('mailto:')
    ) {
      continue;
    }
    if (/^https?:|^\/\//i.test(reference)) {
      problems.push(`index.html loads an external asset: ${reference}`);
      continue;
    }
    // References are relative to index.html (base './'): strip any query,
    // fragment, leading slashes and './' segments before matching entries.
    const path = reference
      .split(/[?#]/, 1)[0]
      .replace(/^(?:\.\/|\/)+/, '');
    if (path && !entries.has(path)) {
      problems.push(`index.html references a missing asset: ${reference}`);
    }
  }

  for (const [name, entry] of entries) {
    if (!['.html', '.js', '.css', '.json', '.svg'].includes(extensionOf(name))) {
      continue;
    }
    for (const match of textOf(entry).matchAll(/https?:\/\/[^\s"'`<>)\\]+/g)) {
      if (!ALLOWED_EXTERNAL_URL.test(match[0])) {
        problems.push(`${name} contains an external URL: ${match[0]}`);
      }
    }
  }

  const totalBytes = [...entries.values()].reduce(
    (total, entry) => total + Buffer.byteLength(entry.data),
    0,
  );
  if (totalBytes > maxBytes) {
    problems.push(
      `artifact payload is ${totalBytes} bytes, over the ${maxBytes}-byte limit`,
    );
  }

  if (problems.length > 0) {
    throw new Error(
      `Jam artifact validation failed:\n${problems
        .map((problem) => `  - ${problem}`)
        .join('\n')}`,
    );
  }

  return {
    files: entries.size,
    totalBytes,
    maxBytes,
    names: [...entries.keys()],
  };
}

/** Build a zip with index.html first and no wrapping directory. */
export function createZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of sortEntries(files)) {
    const name = zipName(entry);
    const nameBytes = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(entry.data)
      ? entry.data
      : Buffer.from(entry.data ?? '');
    const deflated = deflateRawSync(raw, { level: 9 });
    const compressed = deflated.length < raw.length;
    const body = compressed ? deflated : raw;
    const method = compressed ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_FILE_HEADER, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBytes, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL_FILE_HEADER, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((FILE_MODE << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBytes);

    offset += local.length + nameBytes.length + body.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END_OF_CENTRAL_DIRECTORY, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, end]);
}

/** Read a zip produced by createZip (or any ordinary zip) into memory. */
export function readZip(buffer) {
  let eocd = -1;
  const earliest = Math.max(0, buffer.length - 22 - 0xffff);
  for (let cursor = buffer.length - 22; cursor >= earliest; cursor -= 1) {
    if (buffer.readUInt32LE(cursor) === END_OF_CENTRAL_DIRECTORY) {
      eocd = cursor;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a zip archive: missing central directory');

  const count = buffer.readUInt16LE(eocd + 10);
  const directorySize = buffer.readUInt32LE(eocd + 12);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);
  if (directoryOffset + directorySize > buffer.length) {
    throw new Error('Corrupt zip archive: central directory out of range');
  }

  const entries = [];
  let cursor = directoryOffset;
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(cursor) !== CENTRAL_FILE_HEADER) {
      throw new Error('Corrupt zip archive: bad central directory entry');
    }
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer
      .subarray(cursor + 46, cursor + 46 + nameLength)
      .toString('utf8');

    if (buffer.readUInt32LE(localOffset) !== LOCAL_FILE_HEADER) {
      throw new Error(`Corrupt zip archive: bad local entry for ${name}`);
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const data =
      method === 8 ? inflateRawSync(compressed) : Buffer.from(compressed);
    if (data.length !== uncompressedSize) {
      throw new Error(`Corrupt zip archive: size mismatch for ${name}`);
    }
    entries.push({ name, method, data });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export async function extractZip(buffer, targetDir) {
  const root = resolve(targetDir);
  await mkdir(root, { recursive: true });
  for (const entry of readZip(buffer)) {
    const destination = resolve(root, entry.name);
    if (destination !== root && !destination.startsWith(`${root}${sep}`)) {
      throw new Error(`Refusing to extract path outside the target: ${entry.name}`);
    }
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, entry.data);
  }
}

function runBuild() {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npm, ['run', 'build'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error(`Production build failed with exit code ${result.status}`);
  }
}

export async function packageJam(options = {}) {
  const distDir = resolve(options.distDir ?? DEFAULT_DIST_DIR);
  const outFile = resolve(options.outFile ?? DEFAULT_ARTIFACT);
  const maxBytes = options.maxBytes ?? JAM_MAX_BYTES;
  if (options.build !== false) runBuild();

  const files = await collectDistFiles(distDir);
  const report = validateDistFiles(files, { maxBytes });
  const zip = createZip(files);
  if (zip.length > maxBytes) {
    throw new Error(
      `Jam zip is ${zip.length} bytes, over the ${maxBytes}-byte limit`,
    );
  }
  // Re-check the archive itself, not only the folder it came from.
  validateDistFiles(readZip(zip), { maxBytes });

  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, zip);
  return {
    outFile,
    bytes: zip.length,
    files: report.files,
    totalBytes: report.totalBytes,
    maxBytes,
  };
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
    } else if (argument === '--help' || argument === '-h') {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(
      'Usage: node scripts/package-jam.mjs [--no-build] [--dist DIR] [--out FILE] [--max-bytes N]',
    );
    return;
  }
  const result = await packageJam(options);
  const relativeOut = relative(REPO_ROOT, result.outFile) || result.outFile;
  console.log(
    `Jam zip: ${relativeOut} (${result.bytes} bytes, ${result.files} files, ` +
      `${result.totalBytes} bytes of payload, limit ${result.maxBytes})`,
  );
}

const invokedDirectly =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
