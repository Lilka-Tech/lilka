import { expect, test } from 'bun:test';
import { junitTotals } from '../../../src/infrastructure/repo/scripts/ci/junit-summary.mjs';

test('counts the root suite once, rather than double-counting nested suites', () => {
  expect(junitTotals('<testsuites tests="3" failures="1" skipped="1" time="2.5"><testsuite tests="3" failures="1" time="2"/></testsuites>')).toEqual({
    tests: 3,
    failures: 1,
    skipped: 1,
    errors: 0,
    time: 2.5,
  });
});
test('incomplete reports cannot appear as passing zero tests', () => {
  for (const xml of ['', '<testsuites/>', '<testsuites tests="NaN" failures="0" time="1">']) expect(() => junitTotals(xml)).toThrow();
});
