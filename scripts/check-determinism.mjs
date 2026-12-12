import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOTS = ['src/sim', 'src/entities'];
const AMBIENT_RANDOM = /Math\s*\.\s*random/;

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(path)));
    else if (entry.name.endsWith('.ts')) files.push(path);
  }
  return files;
}

const matches = [];
for (const root of ROOTS) {
  for (const file of await sourceFiles(root)) {
    const lines = (await readFile(file, 'utf8')).split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      if (AMBIENT_RANDOM.test(lines[index])) matches.push(`${file}:${index + 1}`);
    }
  }
}

if (matches.length > 0) {
  console.error('Ambient Math.random is forbidden in deterministic simulation code:');
  for (const match of matches) console.error(`  ${match}`);
  process.exit(1);
}

console.log('Determinism gate passed: no Math.random in src/sim or src/entities.');
