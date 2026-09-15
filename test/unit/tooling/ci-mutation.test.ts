import { expect, test } from 'bun:test';
import { mutationImpact } from '../../../scripts/ci/mutation-impact.mjs';
import { assertNativeMutation } from '../../../scripts/ci/native-mutation.mjs';

const report = (summaries: string[]) => ({
  outcomes: [{ scenario: 'Baseline', summary: 'Success' }, ...summaries.map((summary) => ({ summary }))],
  total_mutants: summaries.length,
});
test('native mutation baseline rejects regression', () => {
  expect(assertNativeMutation(report(['CaughtMutant', 'MissedMutant']), 50)).toBe(50);
  expect(() => assertNativeMutation(report(['MissedMutant', 'MissedMutant']), 50)).toThrow();
});
test('native mutation rejects incomplete or failed executions', () => {
  expect(() => assertNativeMutation({ ...report(['CaughtMutant']), total_mutants: 2 }, 50)).toThrow();
  expect(() => assertNativeMutation(report(['Failure']), 0)).toThrow();
  expect(() => assertNativeMutation({ outcomes: [{ scenario: 'Baseline', summary: 'Failure' }] }, 0)).toThrow();
});
test('mutation runs only impacted modules and falls back to full', () => {
  expect(mutationImpact(['src/infrastructure/native/harness-fs/src/lib.rs'])).toEqual({ typescript: false, native: true });
  expect(mutationImpact(['src/server/lilka/knowledge-labs/domain/services/knowledge-graph.service.ts'])).toEqual({ typescript: true, native: false });
  expect(mutationImpact(['src/client/website/Home.tsx'])).toEqual({ typescript: false, native: false });
  expect(mutationImpact(null)).toEqual({ typescript: true, native: true });
  expect(mutationImpact(['bun.lock'])).toEqual({ typescript: true, native: true });
});
