import { describe, expect, it } from 'bun:test';
import { assertModelInvocationAllowed, withClosedModelSelection } from '@/server/shared/modules/ai/closed-model-selection';
import { assertSystem2Allowed, isSystem2Forbidden, withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';

describe('CRU-04 / CRU-27 closed model selection boundary', () => {
  it('allows a configured model to select while generation remains forbidden', async () => {
    await withoutSystem2(async () => {
      expect(() => assertModelInvocationAllowed()).toThrow('SYSTEM_1_ONLY_UNSUPPORTED');
      await withClosedModelSelection(async () => {
        expect(isSystem2Forbidden()).toBe(true);
        expect(() => assertModelInvocationAllowed()).not.toThrow();
        expect(() => assertSystem2Allowed('auxiliary_generation')).toThrow('SYSTEM_1_ONLY_UNSUPPORTED');
      });
      expect(() => assertModelInvocationAllowed()).toThrow('SYSTEM_1_ONLY_UNSUPPORTED');
    });
  });

  it('does not leak authorization to concurrent operations or after a failed selection', async () => {
    await withoutSystem2(async () => {
      const selection = withClosedModelSelection(async () => {
        await Promise.resolve();
        assertModelInvocationAllowed();
        throw new Error('selection failed');
      });
      expect(() => assertModelInvocationAllowed()).toThrow('SYSTEM_1_ONLY_UNSUPPORTED');
      await expect(selection).rejects.toThrow('selection failed');
      expect(() => assertModelInvocationAllowed()).toThrow('SYSTEM_1_ONLY_UNSUPPORTED');
    });
  });
});
