import { describe, expect, test } from 'bun:test';
import { isCustomModelStepEligible } from '@/client/lilka/features/console/views/SettingsView/tabs/custom-model-options';

describe('custom model step options', () => {
  test('accepts a concrete generative model', () => {
    expect(isCustomModelStepEligible({ interactionKind: 'generative', provider: { name: 'openai' } })).toBe(true);
  });

  test('excludes choice models and nested automatic execution chains', () => {
    expect(isCustomModelStepEligible({ interactionKind: 'choice', provider: { name: 'typesafe' } })).toBe(false);
    expect(isCustomModelStepEligible({ executionSequence: [{ type: 'model', id: 'nested' }], provider: { name: 'openai' } })).toBe(false);
    expect(isCustomModelStepEligible({ provider: { name: 'lilka-free' } })).toBe(false);
    expect(isCustomModelStepEligible({ provider: { name: 'custom-models' } })).toBe(false);
  });
});
