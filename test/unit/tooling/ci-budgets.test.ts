import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertBudget, assertCoverage, lcovModules } from '../../../src/infrastructure/repo/scripts/ci/budgets.mjs';
import { readCoverage } from '../../../src/infrastructure/repo/scripts/ci/lcov.mjs';

test('bundle growth is bounded at five percent', () => {
  expect(() => assertBudget({ installer: 105 }, { installer: 100 }, 0.05)).not.toThrow();
  expect(() => assertBudget({ installer: 106 }, { installer: 100 }, 0.05)).toThrow();
});
test('missing artifact metric fails closed', () => expect(() => assertBudget({}, { installer: 100 }, 0.05)).toThrow());
test('coverage regression cannot hide behind another module', () =>
  expect(() => assertCoverage({ api: { lines: 0.8, functions: 0.8 } }, { api: { lines: 0.9, functions: 0.8 } })).toThrow());
test('lcov counts executed lines and functions', () =>
  expect(lcovModules('SF:src/server/api/a.ts\nLF:10\nLH:8\nFNF:2\nFNH:1\nend_of_record', { api: 'src/server/api/' })).toEqual({
    api: { lines: 0.8, functions: 0.5 },
  }));
test('mutation score regression fails via surviving-mutant budget', () => expect(() => assertBudget({ survivors: 3 }, { survivors: 2 })).toThrow());

test('coverage rejects invalid baselines and impossible measured values', () => {
  expect(() => assertCoverage({ api: { lines: 0.8, functions: 0.8 } }, { api: { lines: Number.NaN, functions: 0.8 } })).toThrow();
  expect(() => assertCoverage({ api: { lines: 1.1, functions: 0.8 } }, { api: { lines: 0.8, functions: 0.8 } })).toThrow();
});

test('readCoverage drops uncompiled blank/comment zero-hit artifacts while keeping real uncovered lines', () => {
  const root = mkdtempSync(join(tmpdir(), 'lilka-lcov-test-'));
  try {
    mkdirSync(join(root, 'batch-a'));
    mkdirSync(join(root, 'batch-b'));
    // Batch A only runs constructor (FNH:1): uncompiled method emits blank/comment lines 11 and 12 as DA:*,0
    writeFileSync(
      join(root, 'batch-a', 'lcov.info'),
      ['SF:src/server/shared/database/sample.ts', 'FNF:2', 'FNH:1', 'DA:1,1', 'DA:10,0', 'DA:11,0', 'DA:12,0', 'DA:13,0', 'end_of_record'].join('\n'),
    );
    // Batch B compiles both functions (FNH:2): line 10 hit, lines 11 & 12 are non-executable (omitted), line 13 is a real uncovered branch
    writeFileSync(
      join(root, 'batch-b', 'lcov.info'),
      ['SF:src/server/shared/database/sample.ts', 'FNF:2', 'FNH:2', 'DA:1,1', 'DA:10,4', 'DA:13,0', 'end_of_record'].join('\n'),
    );
    const merged = readCoverage(root);
    const entry = merged.get('src/server/shared/database/sample.ts');
    expect(entry).toBeDefined();
    expect(entry?.functionsFound).toBe(2);
    expect(entry?.functionsHit).toBe(2);
    expect([...(entry?.lines.entries() ?? [])].sort(([a], [b]) => Number(a) - Number(b))).toEqual([
      ['1', 1],
      ['10', 4],
      ['13', 0],
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
