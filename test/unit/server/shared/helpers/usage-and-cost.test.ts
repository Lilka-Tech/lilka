import { describe, expect, it } from 'bun:test';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { resolveGenerationCostModel } from '@/server/shared/helpers/generation-cost-model.helper';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';

describe('resolveGenerationCostModel', () => {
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
});

describe('LanguageModelUsageHelper.calculateCost', () => {
  it('marks local usage without requiring pricing or split tokens', () => {
    expect(LanguageModelUsageHelper.calculateCost({ billingMode: ProviderBillingMode.LOCAL, totalTokens: 100 })).toEqual({ status: 'local', amountUsd: 0 });
  });

  it('calculates metered input, cached input, and output without double-charging reasoning', () => {
    expect(
      LanguageModelUsageHelper.calculateCost({
        billingMode: ProviderBillingMode.METERED,
        inputTokens: 100_000,
        cachedInputTokens: 40_000,
        outputTokens: 50_000,
        pricePerMTokensIn: 10,
        pricePerMTokensCachedIn: 2,
        pricePerMTokensOut: 20,
      }),
    ).toEqual({ status: 'calculated', amountUsd: 1.68 });
  });

  it('uses the normal input rate as a conservative cache fallback', () => {
    expect(
      LanguageModelUsageHelper.calculateCost({
        billingMode: ProviderBillingMode.METERED,
        inputTokens: 100_000,
        cachedInputTokens: 40_000,
        outputTokens: 0,
        pricePerMTokensIn: 10,
        pricePerMTokensOut: 20,
      }),
    ).toEqual({ status: 'calculated', amountUsd: 1 });
  });

  it('marks incomplete pricing, unknown providers, and total-only usage unavailable', () => {
    expect(LanguageModelUsageHelper.calculateCost({ billingMode: ProviderBillingMode.UNKNOWN, inputTokens: 1, outputTokens: 1 })).toEqual({
      status: 'unavailable',
      amountUsd: null,
    });
    expect(LanguageModelUsageHelper.calculateCost({ billingMode: ProviderBillingMode.METERED, inputTokens: 1, outputTokens: 1, pricePerMTokensIn: 1 })).toEqual(
      { status: 'unavailable', amountUsd: null },
    );
    expect(
      LanguageModelUsageHelper.calculateCost({
        billingMode: ProviderBillingMode.METERED,
        totalTokens: 2,
        pricePerMTokensIn: 1,
        pricePerMTokensOut: 1,
      }),
    ).toEqual({ status: 'unavailable', amountUsd: null });
  });
});
