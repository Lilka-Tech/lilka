import { describe, expect, it } from 'bun:test';
import { classifyTestTier, isNativeHistoryTest, TIER_LETTERS, tierConcurrency, tierExecutionOrder } from '../../scripts/lib/test-tiers.mjs';

describe('test-tiers', () => {
  it('classifies tier A pure client and architecture tests', () => {
    expect(classifyTestTier('test/unit/client/lilka/i18n/i18n.test.ts')).toBe('pure');
    expect(classifyTestTier('test/unit/contributions/agreement-policy.test.ts')).toBe('pure');
    expect(classifyTestTier('test/unit/architecture/domain-boundaries.test.ts')).toBe('pure');
  });

  it('classifies tier B sqlite server tests by default', () => {
    expect(classifyTestTier('test/unit/server/lilka/modules/agents/agent.service.test.ts')).toBe('sqlite');
    expect(classifyTestTier('test/integration/server/lilka/memory-gateway-maintenance.integration.test.ts')).toBe('sqlite');
    expect(classifyTestTier('test/unit/server/lilka/modules/memories/curation-agency-readiness.test.ts')).toBe('sqlite');
  });

  it('classifies tier C postgres cloud integration tests', () => {
    expect(classifyTestTier('test/integration/server/cloud/postgres-runner.integration.test.ts')).toBe('postgres');
  });

  it('classifies tier D native-history tests using run-history-isolated rules', () => {
    expect(classifyTestTier('test/integration/server/lilka/history-checkpoint-native.integration.test.ts')).toBe('native-history');
    expect(classifyTestTier('test/unit/server/lilka/modules/memories/history-policy.test.ts')).toBe('native-history');
    expect(isNativeHistoryTest('test/integration/server/lilka/history-checkpoint-native.integration.test.ts')).toBe(true);
    expect(isNativeHistoryTest('test/unit/server/lilka/modules/memories/domain/services/history-curation-scheduling.test.ts')).toBe(true);
    expect(isNativeHistoryTest('test/integration/server/lilka/memory-gateway-maintenance.integration.test.ts')).toBe(false);
    expect(isNativeHistoryTest('test/unit/client/lilka/features/memories/history-panel-ingestion-editor.test.ts')).toBe(false);
  });

  it('classifies tier E e2e tests', () => {
    expect(classifyTestTier('test/e2e/lilka/tasks.e2e.test.ts')).toBe('e2e');
    expect(classifyTestTier('test/e2e/marketplace/auth.e2e.test.ts')).toBe('e2e');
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
