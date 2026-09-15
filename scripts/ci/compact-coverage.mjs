import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readCoverage } from './lcov.mjs';

const directory = resolve(process.argv[2] ?? 'reports/test/coverage');
const combined = readCoverage(directory);
if (!combined.size) throw new Error('No measured coverage to compact');
const output = [...combined]
  .map(([file, entry]) =>
    [
      `SF:${file}`,
      ...[...entry.lines].map(([line, hits]) => `DA:${line},${hits}`),
      `FNF:${entry.functionsFound}`,
      `FNH:${entry.functionsHit}`,
      'end_of_record',
    ].join('\n'),
  )
  .join('\n');
// Replace only after all source reports have been read and the merged report written.
const temporary = `${directory}.merged-${process.pid}`;
mkdirSync(temporary, { recursive: true });
writeFileSync(`${temporary}/lcov.info`, output + '\n');
rmSync(directory, { recursive: true });
renameSync(temporary, directory);
console.log(`Coverage compacted: ${combined.size} sources, ${Buffer.byteLength(output)} bytes; line union and conservative function totals preserved.`);
