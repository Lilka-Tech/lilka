import { expect, test } from 'bun:test';
import { assertBudget, assertCoverage, lcovModules } from '../../../src/infrastructure/repo/scripts/ci/budgets.mjs';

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
