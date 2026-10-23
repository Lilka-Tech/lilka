import { describe, expect, test } from 'bun:test';
import { isRouterDraftValid } from '@/client/lilka/features/console/views/SettingsView/tabs/RouterModelEditor';
import { createRouterConfig, isRouterModelEligible } from '@/client/lilka/features/console/views/SettingsView/tabs/router-model-options';

const models = [
  { id: 'g', name: 'Generative', interactionKind: 'generative', provider: { id: 'p', name: 'local' } },
  { id: 'c', name: 'Choice', interactionKind: 'choice', provider: { id: 'p', name: 'typesafe' } },
];
const base = () => ({ ...createRouterConfig(), candidates: [{ type: 'model' as const, id: 'g' }], decisionModel: { type: 'model' as const, id: 'c' } });

describe('router editor eligibility and validation', () => {
  test('only the decision role admits choice models', () => {
    expect(isRouterModelEligible(models[1], 'decision')).toBe(true);
    expect(isRouterModelEligible(models[1], 'candidate')).toBe(false);
    expect(isRouterModelEligible(models[1], 'synthesis')).toBe(false);
  });
  test('rejects nested routers, fallback sequences, and unsupported account transport', () => {
    for (const role of ['candidate', 'decision', 'synthesis'] as const) {
      expect(isRouterModelEligible({ ...models[0], routerConfig: {} }, role)).toBe(false);
      expect(isRouterModelEligible({ ...models[0], executionSequence: [{}] }, role)).toBe(false);
      for (const name of ['custom-models', 'lilka-free', 'github-copilot-account']) {
        expect(isRouterModelEligible({ ...models[0], provider: { name } }, role)).toBe(false);
      }
    }
  });
  test('supports one participant and a generative decision model as the synthesizer', () => {
    expect(isRouterDraftValid(base(), models, [])).toBe(true);
    expect(isRouterDraftValid({ ...base(), mode: 'auto' }, models, [])).toBe(false);
    expect(isRouterDraftValid({ ...base(), mode: 'auto', decisionModel: { type: 'model', id: 'g' } }, models, [])).toBe(true);
    expect(isRouterDraftValid({ ...base(), mode: 'synthesize', synthesisModel: { type: 'model', id: 'c' } }, models, [])).toBe(false);
  });
  test('rejects unavailable connections and invalid timing, token and duplicate entries', () => {
    expect(isRouterDraftValid({ ...base(), decisionModel: { type: 'model', id: 'c', credentialId: 'missing' } }, models, [])).toBe(false);
    for (const invalid of [
      { timeoutMs: 99 },
      { timeoutMs: 300001 },
      { decisionTimeoutMs: 99 },
      { maxOutputTokens: 0 },
      { maxOutputTokens: 32769 },
      { criteria: '  ' },
      { candidates: [] },
      { candidates: [...base().candidates, ...base().candidates] },
    ]) {
      expect(isRouterDraftValid({ ...base(), ...invalid }, models, [])).toBe(false);
    }
    expect(isRouterDraftValid({ ...base(), timeoutMs: 100, decisionTimeoutMs: 300000, maxOutputTokens: 1 }, models, [])).toBe(true);
  });
});
