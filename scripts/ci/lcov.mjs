import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(directory, entry.name)) : entry.name === 'lcov.info' ? [join(directory, entry.name)] : [],
  );
}
function sourcePath(record) {
  const source = record.match(/^SF:(.+)$/m)?.[1]?.replaceAll('\\', '/');
  if (!source) return null;
  return source.includes('/src/') ? source.slice(source.indexOf('/src/') + 1) : source;
}
function mergeLine(entry, line) {
  const data = line.match(/^DA:(\d+),(\d+)/);
  if (data) entry.lines.set(data[1], Math.max(entry.lines.get(data[1]) ?? 0, +data[2]));
  mergeFunctions(entry, line);
}
function mergeFunctions(entry, line) {
  const found = line.match(/^FNF:(\d+)/);
  if (found) entry.functionsFound = Math.max(entry.functionsFound, +found[1]);
  const hit = line.match(/^FNH:(\d+)/);
  if (hit) entry.functionsHit = Math.max(entry.functionsHit, +hit[1]);
}
function mergeRecord(combined, record) {
  const source = sourcePath(record);
  if (!source) return;
  const entry = combined.get(source) ?? { lines: new Map(), functionsFound: 0, functionsHit: 0 };
  for (const line of record.split('\n')) mergeLine(entry, line);
  combined.set(source, entry);
}
export function readCoverage(directory) {
  const combined = new Map();
  for (const file of files(directory)) {
    for (const record of readFileSync(file, 'utf8').split('end_of_record')) mergeRecord(combined, record);
  }
  return combined;
}
