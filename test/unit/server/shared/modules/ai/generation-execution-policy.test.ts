import { describe, expect, it } from 'bun:test';
import {
  assertGenerationAllowed,
  bindWithoutGeneration,
  isGenerationBlocked,
  isGenerationBlockedForRun,
  withoutGeneration,
} from '@/server/shared/modules/ai/generation-execution-policy';

describe('generation execution boundary', () => {
  it('inherits a closed generation boundary without leaking it to adjacent work', async () => {
    const blocked = withoutGeneration(async () => {
      expect(isGenerationBlocked()).toBe(true);
      expect(() => assertGenerationAllowed('child')).toThrow('GENERATION_UNSUPPORTED: child');
    });
    expect(isGenerationBlocked()).toBe(false);
    await blocked;
    expect(isGenerationBlocked()).toBe(false);
  });

  it('releases correlated run state when a bound stream completes', async () => {
    async function* source() {
      expect(isGenerationBlocked()).toBe(true);
      yield 'value';
      return 'done';
    }
    const stream = bindWithoutGeneration(source(), 'closed-run');
    expect(await stream.next()).toEqual({ done: false, value: 'value' });
    expect(isGenerationBlockedForRun('closed-run')).toBe(true);
    expect(await stream.next()).toEqual({ done: true, value: 'done' });
    expect(isGenerationBlockedForRun('closed-run')).toBe(false);
  });
});
