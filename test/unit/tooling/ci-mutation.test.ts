import { expect, test } from 'bun:test';
import { assertMutation } from '../../../src/infrastructure/repo/scripts/ci/check-mutation.mjs';
import { mutationImpact, mutationTargets } from '../../../src/infrastructure/repo/scripts/ci/mutation-impact.mjs';
import { assertNativeMutation } from '../../../src/infrastructure/repo/scripts/ci/native-mutation.mjs';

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

test('TypeScript mutation rejects missing, failed, unknown and regressed outcomes', () => {
  const baseline = { 'critical.ts': 50 };
  const result = (statuses: string[]) => ({ files: { 'critical.ts': { mutants: statuses.map((status) => ({ status })) } } });
  expect(() => assertMutation(result(['Killed', 'Survived']), baseline)).not.toThrow();
  for (const status of ['Pending', 'RuntimeError', 'unknown', 'Survived', 'NoCoverage']) {
    expect(() => assertMutation(result([status]), baseline)).toThrow();
  }
  expect(() => assertMutation({ files: {} }, baseline)).toThrow();
  expect(() => assertMutation(result(['Ignored']), baseline)).toThrow();
});

test('mutation selects changed persistence or retrieval modules and expands shared changes', () => {
  expect(mutationTargets(['src/server/shared/database/sqlite-integrity.service.ts'])).toHaveLength(2);
  expect(mutationTargets(['test/unit/server/lilka/modules/knowledge-labs/entity.test.ts'])).toHaveLength(3);
  expect(mutationTargets(['bun.lock'])).toHaveLength(5);
  expect(mutationTargets(null)).toHaveLength(5);
});
