import { describe, expect, it } from 'bun:test';
import { accumulateStepUsage } from '@/server/lilka/tasks/domain/services/task-usage.helper';

describe('accumulateStepUsage', () => {
  it('accumulates split input/output tokens', () => {
    const usage = { tokensIn: 0, tokensOut: 0, costUsd: null };
    accumulateStepUsage({ inputTokens: 10, outputTokens: 20 }, usage);
    expect(usage.tokensIn).toBe(10);
    expect(usage.tokensOut).toBe(20);
  });

  it('falls back to prompt/completion token names', () => {
    const usage = { tokensIn: 0, tokensOut: 0, costUsd: null };
    accumulateStepUsage({ promptTokens: 5, completionTokens: 7 }, usage);
    expect(usage.tokensIn).toBe(5);
    expect(usage.tokensOut).toBe(7);
  });

  it('surfaces total-only usage so runs do not show empty metrics', () => {
    const usage = { tokensIn: 0, tokensOut: 0, costUsd: null };
    accumulateStepUsage({ totalTokens: 42 }, usage);
    expect(usage.tokensIn + usage.tokensOut).toBe(42);
  });

  it('is a no-op when usage is undefined', () => {
    const usage = { tokensIn: 3, tokensOut: 4, costUsd: null };
    accumulateStepUsage(undefined, usage);
    expect(usage.tokensIn).toBe(3);
    expect(usage.tokensOut).toBe(4);
  });

  it('preserves local, calculated, and unavailable cost states', () => {
    const local = { tokensIn: 0, tokensOut: 0, costUsd: null, costStatus: undefined as 'local' | 'calculated' | 'unavailable' | undefined };
    accumulateStepUsage({ inputTokens: 1, costStatus: 'local', costUsd: 0 }, local);
    expect(local).toMatchObject({ costStatus: 'local', costUsd: 0 });

    accumulateStepUsage({ outputTokens: 1, costStatus: 'calculated', costUsd: 0.25 }, local);
    expect(local).toMatchObject({ costStatus: 'calculated', costUsd: 0.25 });

    accumulateStepUsage({ totalTokens: 1, costStatus: 'unavailable' }, local);
    expect(local).toMatchObject({ costStatus: 'unavailable', costUsd: null });
  });
});
