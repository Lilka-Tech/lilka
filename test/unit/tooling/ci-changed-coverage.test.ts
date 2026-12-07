import { expect, test } from 'bun:test';
import { addedLines, assertChangedCoverage } from '../../../src/infrastructure/repo/scripts/ci/changed-coverage.mjs';

const file = 'src/server/api/billing/charge.ts';
const measured = (hits: number) =>
  new Map([
    [
      file,
      {
        lines: new Map([
          ['4', hits],
          ['5', 0],
        ]),
      },
    ],
  ]);
test('changed critical executable lines must be covered even when the module floor passes', () => {
  expect(() => assertChangedCoverage(measured(1), [[file, ['4']]])).not.toThrow();
  expect(() => assertChangedCoverage(measured(0), [[file, ['4']]])).toThrow('Uncovered changed critical lines');
});
test('new critical files cannot disappear from coverage', () => {
  expect(() => assertChangedCoverage(new Map(), [[file, ['4']]])).toThrow('never measured');
});
test('deletions and non-executable changed lines do not invent executable coverage', () => {
  expect(() => assertChangedCoverage(new Map(), [[file, []]])).not.toThrow();
  expect(() => assertChangedCoverage(measured(1), [[file, ['3', '4']]])).not.toThrow();
});
test('diff parsing preserves additions, replacements and deletions', () => {
  expect(addedLines('@@ -1,0 +2,2 @@\n+x\n+y\n@@ -7 +9 @@\n-a\n+b\n@@ -10 +12,0 @@\n-c')).toEqual(['2', '3', '9']);
});
