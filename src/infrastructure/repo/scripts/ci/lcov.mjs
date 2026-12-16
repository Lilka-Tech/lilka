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
function parseRecord(record) {
  const lines = new Map();
  let functionsFound = 0;
  let functionsHit = 0;
  for (const line of record.split('\n')) {
    const data = line.match(/^DA:(\d+),(\d+)/);
    if (data) lines.set(data[1], Math.max(lines.get(data[1]) ?? 0, +data[2]));
    const found = line.match(/^FNF:(\d+)/);
    if (found) functionsFound = Math.max(functionsFound, +found[1]);
    const hit = line.match(/^FNH:(\d+)/);
    if (hit) functionsHit = Math.max(functionsHit, +hit[1]);
  }
  return { lines, functionsFound, functionsHit };
}
function recordHitLines(hitLines, parsedLines) {
  for (const [line, hits] of parsedLines) {
    if (hits > 0) hitLines.set(line, Math.max(hitLines.get(line) ?? 0, hits));
  }
}
function intersectCommonLines(commonLines, parsedLines) {
  if (commonLines === null) return new Set(parsedLines.keys());
  for (const line of commonLines) {
    if (!parsedLines.has(line)) commonLines.delete(line);
  }
  return commonLines;
}
function mergeRecord(combined, record) {
  const source = sourcePath(record);
  if (!source) return;
  const parsed = parseRecord(record);
  const entry = combined.get(source) ?? { hitLines: new Map(), commonLines: null, functionsFound: 0, functionsHit: 0 };
  // Bun emits contiguous DA:<line>,0 spans (including blank lines, comments, and TS type lines)
  // for functions that were never JIT-compiled in a batch, whereas a batch that compiles a
  // function omits non-executable lines while keeping uncovered executable statements as DA:<line>,0.
  // Intersecting line keys across records keeps every real uncovered statement and drops
  // uncompiled non-executable artifacts.
  if (parsed.lines.size > 0) {
    recordHitLines(entry.hitLines, parsed.lines);
    entry.commonLines = intersectCommonLines(entry.commonLines, parsed.lines);
  }
  entry.functionsFound = Math.max(entry.functionsFound, parsed.functionsFound);
  entry.functionsHit = Math.max(entry.functionsHit, parsed.functionsHit);
  combined.set(source, entry);
}
export function readCoverage(directory) {
  const raw = new Map();
  for (const file of files(directory)) {
    for (const record of readFileSync(file, 'utf8').split('end_of_record')) mergeRecord(raw, record);
  }
  const combined = new Map();
  for (const [source, entry] of raw) {
    const lines = new Map(entry.hitLines);
    if (entry.commonLines) {
      for (const line of entry.commonLines) {
        if (!lines.has(line)) lines.set(line, 0);
      }
    }
    combined.set(source, {
      lines,
      functionsFound: entry.functionsFound,
      functionsHit: entry.functionsHit,
    });
  }
  return combined;
}
