import { describe, expect, it } from 'bun:test';
import {
  classifyTestTier,
  isNativeHistoryTest,
  requiresFileIsolation,
  TIER_LETTERS,
  tierConcurrency,
  tierExecutionOrder,
} from '../../scripts/lib/test-tiers.mjs';

describe('test-tiers', () => {
  it('classifies pure client, shared, architecture, tooling, and deterministic server unit tests as tier A (pure)', () => {
    expect(classifyTestTier('test/unit/client/lilka/i18n/i18n.test.ts')).toBe('pure');
    expect(classifyTestTier('test/unit/shared/presentation-redaction.test.ts')).toBe('pure');
    expect(classifyTestTier('test/unit/contributions/agreement-policy.test.ts')).toBe('pure');
    expect(classifyTestTier('test/unit/architecture/domain-boundaries.test.ts')).toBe('pure');
    expect(classifyTestTier('test/unit/tooling/ci-gates.test.ts')).toBe('pure');
    expect(classifyTestTier('test/unit/server/lilka/modules/agents/agent.service.test.ts', 'export const pure = 1;')).toBe('pure');
  });

  it('classifies integration and SQLite-backed unit tests as tier B (sqlite)', () => {
    expect(classifyTestTier('test/integration/server/lilka/memory-gateway-maintenance.integration.test.ts')).toBe('sqlite');
    expect(classifyTestTier('test/unit/server/lilka/modules/agents/db.test.ts', 'const ds = new DataSource({});')).toBe('sqlite');
  });

  it('classifies postgres server integration tests as tier C (postgres)', () => {
    expect(classifyTestTier('test/integration/server/cloud/postgres-runner.integration.test.ts')).toBe('postgres');
    expect(classifyTestTier('test/integration/server/api/auth.integration.test.ts')).toBe('postgres');
    expect(classifyTestTier('test/integration/server/apps/coding-agents.integration.test.ts')).toBe('postgres');
    expect(classifyTestTier('test/integration/server/marketplace/postgres-tenancy-billing.integration.test.ts')).toBe('postgres');
  });

  it('classifies native-history integration suites as tier D (native-history)', () => {
    expect(classifyTestTier('test/integration/server/lilka/history-checkpoint-native.integration.test.ts')).toBe('native-history');
    expect(classifyTestTier('test/integration/server/lilka/history/history-deletion-cleanup.integration.test.ts')).toBe('native-history');
    expect(isNativeHistoryTest('test/integration/server/lilka/history-checkpoint-native.integration.test.ts')).toBe(true);
    expect(isNativeHistoryTest('test/integration/server/lilka/history/history-native-storage.integration.test.ts')).toBe(true);
    expect(isNativeHistoryTest('test/integration/server/lilka/memory-gateway-maintenance.integration.test.ts')).toBe(false);
    expect(isNativeHistoryTest('test/unit/client/lilka/features/memories/history-panel-ingestion-editor.test.ts')).toBe(false);
    expect(isNativeHistoryTest('test/unit/server/lilka/modules/memories/history-policy.test.ts')).toBe(false);
  });

  it('classifies tier E e2e tests', () => {
    expect(classifyTestTier('test/e2e/lilka/tasks.e2e.test.ts')).toBe('e2e');
    expect(classifyTestTier('test/e2e/marketplace/auth.e2e.test.ts')).toBe('e2e');
  });

  it('isolates only suites with process/module/global hazards instead of blanket directory prefixes', () => {
    expect(requiresFileIsolation('test/unit/server/lilka/pure.test.ts', 'expect(1 + 1).toBe(2);')).toBe(false);
    expect(requiresFileIsolation('test/unit/client/lilka/pure.test.ts', 'expect(1 + 1).toBe(2);')).toBe(false);
    expect(requiresFileIsolation('test/unit/server/lilka/mocked.test.ts', 'mock.module("node:fs", () => ({}));')).toBe(true);
    expect(requiresFileIsolation('test/unit/client/lilka/dom.test.tsx', 'const w = new Window();')).toBe(true);
    expect(requiresFileIsolation('test/integration/server/lilka/foo.integration.test.ts')).toBe(true);
    expect(requiresFileIsolation('test/e2e/lilka/foo.e2e.test.ts')).toBe(true);
  });

  it('normalizes Windows-style paths', () => {
    expect(classifyTestTier('test\\unit\\client\\lilka\\i18n\\i18n.test.ts')).toBe('pure');
    expect(classifyTestTier('test\\integration\\server\\lilka\\history-packaged-native.integration.test.ts')).toBe('native-history');
  });

  it('exposes tier letters, concurrency, and execution order', () => {
    expect(TIER_LETTERS).toEqual({
      pure: 'A',
      sqlite: 'B',
      postgres: 'C',
      'native-history': 'D',
      e2e: 'E',
    });
    expect(tierConcurrency('pure')).toBe(8);
    expect(tierConcurrency('sqlite')).toBe(2);
    expect(tierConcurrency('postgres')).toBe(1);
    expect(tierExecutionOrder()).toEqual(['pure', 'sqlite', 'postgres', 'native-history', 'e2e']);
  });
});
