import { describe, expect, it } from 'bun:test';
import { evaluateQualityGate } from '@/server/shared/harness-kernel/quality-gate';

describe('harness-kernel quality gate heuristics', () => {
  it('rejects outputs that explicitly say not approved', () => {
    const result = evaluateQualityGate('Review result: not approved because scope is incomplete.');
    expect(result.passed).toBe(false);
  });
});
