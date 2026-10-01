import { expect, it } from 'bun:test';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { resolveGenerationCostModel } from '@/server/shared/helpers/generation-cost-model.helper';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';

const primary = { id: 'choice', interactionKind: 'choice', billingMode: ProviderBillingMode.LOCAL, pricePerMTokensIn: 0, pricePerMTokensOut: 0 };
const generator = { id: 'generator', interactionKind: 'generative', billingMode: ProviderBillingMode.METERED, pricePerMTokensIn: 10, pricePerMTokensOut: 20 };
it('charges delegated content tokens using the configured metered generator rather than the local choice model', () => {
  const model = resolveGenerationCostModel(primary, generator, {
    delegatedGeneration: { modelId: generator.id, usage: { inputTokens: 100000, outputTokens: 50000 } },
  });
  expect(model).toBe(generator);
  expect(LanguageModelUsageHelper.calculateCost({ ...model, inputTokens: 100000, outputTokens: 50000 })).toEqual({ status: 'calculated', amountUsd: 2 });
});
it('preserves primary billing without a valid configured delegation and never selects an arbitrary model', () => {
  for (const metadata of [undefined, {}, { delegatedGeneration: null }, { delegatedGeneration: { modelId: 'other' } }, { delegatedGeneration: 'generator' }])
    expect(resolveGenerationCostModel(primary, generator, metadata)).toBe(primary);
  expect(resolveGenerationCostModel(primary, null, { delegatedGeneration: { modelId: generator.id } })).toBe(primary);
  expect(resolveGenerationCostModel({ ...primary, interactionKind: 'generative' }, generator, { delegatedGeneration: { modelId: generator.id } })?.id).toBe(
    primary.id,
  );
});
