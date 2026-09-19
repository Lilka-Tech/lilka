import { describe, expect, it } from 'bun:test';
import { resolveExecutionStrategy, shouldUseSystem1 } from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

const backend = { decisionModelId: '00000000-0000-4000-8000-000000000001', decisionMode: DecisionMode.AUTHORITY } as const;

describe('execution strategy compatibility (CRP-01/02/04)', () => {
  it('preserves generative-only behavior for absent, disabled, and unavailable System 1', () => {
    for (const executionStrategy of [undefined, null, ExecutionStrategy.SYSTEM_2_ONLY, ExecutionStrategy.SYSTEM_1_FIRST, ExecutionStrategy.SYSTEM_2_FIRST]) {
      for (const config of [{}, { ...backend, decisionModelId: null }, { ...backend, decisionMode: DecisionMode.NONE }]) {
        expect(resolveExecutionStrategy({ ...config, executionStrategy })).toBe(ExecutionStrategy.SYSTEM_2_ONLY);
        expect(shouldUseSystem1({ ...config, executionStrategy })).toBe(false);
      }
    }
  });

  it('preserves explicit System 1 Only without backend authority and never enables an invalid decision backend (CRP-28/32)', () => {
    for (const decisionModelId of [undefined, null, '', backend.decisionModelId]) {
      for (const decisionMode of [undefined, null, DecisionMode.NONE, DecisionMode.SHADOW, DecisionMode.AUTHORITY]) {
        const config = { executionStrategy: 'system_1_only' as ExecutionStrategy, decisionModelId, decisionMode };
        expect(resolveExecutionStrategy(config)).toBe('system_1_only');
        expect(shouldUseSystem1(config)).toBe(Boolean(decisionModelId) && decisionMode === DecisionMode.AUTHORITY);
      }
    }
  });

  it('preserves legacy System 2 First when System 1 was already enabled', () => {
    for (const executionStrategy of [undefined, null]) {
      for (const decisionMode of [DecisionMode.AUTHORITY, DecisionMode.SHADOW]) {
        expect(resolveExecutionStrategy({ ...backend, decisionMode, executionStrategy })).toBe(ExecutionStrategy.SYSTEM_2_FIRST);
        expect(shouldUseSystem1({ ...backend, decisionMode, executionStrategy })).toBe(true);
      }
    }
  });

  it('honors every explicit strategy with authority and a configured backend', () => {
    for (const executionStrategy of Object.values(ExecutionStrategy)) {
      expect(resolveExecutionStrategy({ ...backend, executionStrategy })).toBe(executionStrategy);
      expect(shouldUseSystem1({ ...backend, executionStrategy })).toBe(executionStrategy !== ExecutionStrategy.SYSTEM_2_ONLY);
    }
  });

  it('keeps shadow in System 2 control while System 2 Only never enables System 1', () => {
    expect(resolveExecutionStrategy({ ...backend, decisionMode: DecisionMode.SHADOW, executionStrategy: ExecutionStrategy.SYSTEM_1_FIRST })).toBe(
      ExecutionStrategy.SYSTEM_2_FIRST,
    );
    expect(shouldUseSystem1({ ...backend, decisionMode: DecisionMode.SHADOW, executionStrategy: ExecutionStrategy.SYSTEM_2_ONLY })).toBe(false);
  });
});
