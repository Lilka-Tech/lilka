import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validateEntry } from './catalog-contract.mjs';
import { ENTRIES_ROOT } from './config.mjs';

export const entryPath = (entry) => `${ENTRIES_ROOT}/${createHash('sha256').update(`${entry.type}:${entry.id}@${entry.version}`).digest('hex')}.json`;

export function compileEntries(entries) {
  const seen = new Set();
  for (const entry of entries) {
    validateEntry(entry);
    const key = `${entry.type}:${entry.id}@${entry.version}`;
    if (seen.has(key)) throw new Error(`Duplicate entry ${key}`);
    seen.add(key);
  }
  const sorted = [...entries].sort((left, right) => `${left.type}:${left.id}@${left.version}`.localeCompare(`${right.type}:${right.id}@${right.version}`));
  return {
    index: sorted,
    agents: sorted.filter((entry) => entry.type === 'agent'),
    agencies: sorted.filter((entry) => entry.type === 'agency'),
    skills: sorted.filter((entry) => entry.type === 'skill'),
    appearances: sorted.filter((entry) => ['theme', 'iconTheme'].includes(entry.type)),
  };
}

export async function readRegistry(root = process.cwd()) {
  const directory = join(root, ENTRIES_ROOT);
  const entries = [];
  for (const name of await readdir(directory)) {
    const relative = `${ENTRIES_ROOT}/${name}`;
    const fullPath = join(root, relative);
    if (!/^[a-f0-9]{64}\.json$/.test(name)) throw new Error(`Invalid registry path ${relative}`);
    const info = await lstat(fullPath);
    if (info.isSymbolicLink() || !info.isFile()) throw new Error(`Invalid registry path ${relative}`);
    const entry = JSON.parse(await readFile(fullPath, 'utf8'));
    if (entryPath(entry) !== relative) throw new Error(`Entry identity/path mismatch ${relative}`);
    entries.push(entry);
  }
  return compileEntries(entries);
}
