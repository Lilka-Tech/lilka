import { describe, expect, it } from 'bun:test';
import type { OpenRouterCatalogModel } from '@/server/lilka/usage/domain/contracts/usage-pricing-catalog.port';
import { UsageBillingCategory } from '@/server/lilka/usage/domain/enums/usage-billing-category.enum';
import { UsagePricingMethod } from '@/server/lilka/usage/domain/enums/usage-pricing-method.enum';
import { DEFAULT_MODEL_ALIASES } from '@/server/lilka/usage/domain/services/subscription-presets.catalog';
import { UsagePricingEngineService } from '@/server/lilka/usage/domain/services/usage-pricing-engine.service';

const SAMPLE_CATALOG: OpenRouterCatalogModel[] = [
  {
    modelId: 'anthropic/claude-sonnet-4.5',
    name: 'Claude Sonnet 4.5',
    contextLength: 200_000,
    promptPrice: 3 / 1_000_000,
    completionPrice: 15 / 1_000_000,
    cacheReadPrice: 0.3 / 1_000_000,
    cacheWritePrice: 3.75 / 1_000_000,
    cacheWrite1hPrice: 6 / 1_000_000,
    reasoningPrice: 15 / 1_000_000,
    overrides: [
      {
        minPromptTokens: 200_000,
        prompt: 6 / 1_000_000,
        completion: 22.5 / 1_000_000,
        cacheRead: 0.6 / 1_000_000,
        cacheWrite: 7.5 / 1_000_000,
        cacheWrite1h: 12 / 1_000_000,
        reasoning: null,
      },
    ],
    isFree: false,
  },
  {
    modelId: 'anthropic/claude-sonnet-4',
    name: 'Claude Sonnet 4',
    contextLength: 200_000,
    promptPrice: 3 / 1_000_000,
    completionPrice: 15 / 1_000_000,
    cacheReadPrice: null,
    cacheWritePrice: null,
    cacheWrite1hPrice: null,
    reasoningPrice: null,
    overrides: [
      {
        minPromptTokens: 200_000,
        prompt: 6 / 1_000_000,
        completion: 22.5 / 1_000_000,
        cacheRead: null,
        cacheWrite: null,
        cacheWrite1h: null,
        reasoning: null,
      },
    ],
    isFree: false,
  },
  {
    modelId: 'google/gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    contextLength: 1_000_000,
    promptPrice: 0.3 / 1_000_000,
    completionPrice: 2.5 / 1_000_000,
    cacheReadPrice: 0.075 / 1_000_000,
    cacheWritePrice: null,
    cacheWrite1hPrice: null,
    reasoningPrice: null,
    overrides: null,
    isFree: false,
  },
  {
    modelId: 'deepseek/deepseek-chat-v3-0324',
    name: 'DeepSeek V3 0324',
    contextLength: 128_000,
    promptPrice: 0.25 / 1_000_000,
    completionPrice: 1 / 1_000_000,
    cacheReadPrice: 0.025 / 1_000_000,
    cacheWritePrice: null,
    cacheWrite1hPrice: null,
    reasoningPrice: 1 / 1_000_000,
    overrides: null,
    isFree: false,
  },
  {
    modelId: 'deepseek/deepseek-chat-v3-0324:free',
    name: 'DeepSeek V3 0324 (Free)',
    contextLength: 128_000,
    promptPrice: 0,
    completionPrice: 0,
    cacheReadPrice: 0,
    cacheWritePrice: 0,
    cacheWrite1hPrice: 0,
    reasoningPrice: 0,
    overrides: null,
    isFree: true,
  },
  {
    modelId: 'openai/gpt-5',
    name: 'GPT-5',
    contextLength: 200_000,
    promptPrice: 2 / 1_000_000,
    completionPrice: 8 / 1_000_000,
    cacheReadPrice: 0.2 / 1_000_000,
    cacheWritePrice: null,
    cacheWrite1hPrice: null,
    reasoningPrice: 8 / 1_000_000,
    overrides: null,
    isFree: false,
  },
];

describe('UsagePricingEngineService', () => {
  const service = new UsagePricingEngineService();
  const defaultAliases = DEFAULT_MODEL_ALIASES.map((alias) => ({
    pattern: alias.pattern,
    targetModelId: alias.targetModelId,
    isDefault: true,
  }));

  it('normalizes Bedrock/Anthropic prefixes, dashed Claude versions, effort suffixes, and date stamps', () => {
    const engine = service.createEngine(SAMPLE_CATALOG, defaultAliases);

    const bedrock = engine.priceEvent({
      source: 'claude',
      rawModel: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
      billingCategory: UsageBillingCategory.ENTERPRISE,
      inputTokens: 1_000_000,
      outputTokens: 100_000,
    });
    expect(bedrock.resolvedModel).toBe('anthropic/claude-sonnet-4.5');
    expect(bedrock.pricingMethod).toBe(UsagePricingMethod.OPENROUTER_EXACT);
    expect(bedrock.apiEquivUsd).toBeCloseTo(6 + 2.25, 6);

    const underTier = engine.priceEvent({
      source: 'claude',
      rawModel: 'claude-sonnet-4-5-thinking-high',
      billingCategory: UsageBillingCategory.SUBSCRIPTION,
      inputTokens: 100_000,
      outputTokens: 10_000,
      cacheReadTokens: 50_000,
      cacheWriteTokens: 10_000,
      cacheWrite1hTokens: 10_000,
      reasoningTokens: 5_000,
      reasoningIncludedInOutput: false,
    });
    expect(underTier.resolvedModel).toBe('anthropic/claude-sonnet-4.5');
    expect(underTier.apiEquivUsd).toBeCloseTo(0.3 + 0.015 + 0.0375 + 0.06 + 0.15 + 0.075, 6);
  });

  it('derives fallback cache and reasoning tier rates after applying prompt and completion overrides', () => {
    const engine = service.createEngine(SAMPLE_CATALOG, defaultAliases);

    const overTier = engine.priceEvent({
      source: 'claude',
      rawModel: 'anthropic/claude-sonnet-4',
      billingCategory: UsageBillingCategory.SUBSCRIPTION,
      inputTokens: 200_000,
      cacheReadTokens: 100_000,
      cacheWriteTokens: 100_000,
      cacheWrite1hTokens: 100_000,
      outputTokens: 100_000,
      reasoningTokens: 100_000,
      reasoningIncludedInOutput: false,
    });

    // Overridden prompt=$6/M -> cacheRead=$0.6/M, cacheWrite=$7.5/M, cacheWrite1h=$12/M
    // Overridden completion=$22.5/M -> reasoning=$22.5/M
    const expectedUsd = 1.2 + 0.06 + 0.75 + 1.2 + 2.25 + 2.25;
    expect(overTier.apiEquivUsd).toBeCloseTo(expectedUsd, 6);
  });

  it('resolves valid default aliases and Gemini family relax variants cleanly', () => {
    const engine = service.createEngine(SAMPLE_CATALOG, defaultAliases);

    const kiroAuto = engine.resolveModel('kiro', 'auto');
    expect(kiroAuto.resolvedModel).toBe('anthropic/claude-sonnet-4');
    expect(kiroAuto.pricingMethod).toBe(UsagePricingMethod.ALIAS_REFERENCE);

    const antigravityUnknown = engine.resolveModel('antigravity', 'unknown');
    expect(antigravityUnknown.resolvedModel).toBe('google/gemini-2.5-flash');
    expect(antigravityUnknown.pricingMethod).toBe(UsagePricingMethod.ALIAS_REFERENCE);

    const kiloFree = engine.resolveModel('kilo', 'kilo-auto/free');
    expect(kiloFree.resolvedModel).toBe('deepseek/deepseek-chat-v3-0324');
    expect(kiloFree.pricingMethod).toBe(UsagePricingMethod.ALIAS_REFERENCE);

    const geminiRelax = engine.resolveModel('gemini-cli', 'gemini-3-flash-preview');
    expect(geminiRelax.resolvedModel).toBe('google/gemini-2.5-flash');
    expect(geminiRelax.pricingMethod).toBe(UsagePricingMethod.OPENROUTER_EXACT);
  });

  it('maps :free models to paid reference rates and marks them openrouter_free_to_paid', () => {
    const engine = service.createEngine(SAMPLE_CATALOG, defaultAliases);

    const priced = engine.priceEvent({
      source: 'free-auto',
      rawModel: 'deepseek/deepseek-chat-v3-0324:free',
      billingCategory: UsageBillingCategory.FREE,
      inputTokens: 1_000_000,
      outputTokens: 500_000,
    });

    expect(priced.resolvedModel).toBe('deepseek/deepseek-chat-v3-0324');
    expect(priced.pricingMethod).toBe(UsagePricingMethod.OPENROUTER_FREE_TO_PAID);
    expect(priced.apiEquivUsd).toBeCloseTo(0.75, 6);
  });

  it('prioritizes configured model prices and recordedCostUsd for metered calls only', () => {
    const engine = service.createEngine(SAMPLE_CATALOG, defaultAliases);

    const meteredConfigured = engine.priceEvent({
      source: 'lilka',
      rawModel: 'gpt-5',
      billingCategory: UsageBillingCategory.METERED,
      configuredPricing: { pricePerMTokensIn: 10, pricePerMTokensOut: 20, pricePerMTokensCachedIn: 2 },
      inputTokens: 100_000,
      cacheReadTokens: 40_000,
      outputTokens: 50_000,
      cacheReadIncludedInInput: true,
    });
    expect(meteredConfigured.pricingMethod).toBe(UsagePricingMethod.CONFIGURED);
    expect(meteredConfigured.apiEquivUsd).toBeCloseTo(1.68, 6);

    const meteredRecordedFallback = engine.priceEvent({
      source: 'lilka',
      rawModel: 'private-internal-model',
      billingCategory: UsageBillingCategory.METERED,
      recordedCostUsd: 0.42,
      inputTokens: 1_000,
      outputTokens: 500,
    });
    expect(meteredRecordedFallback.pricingMethod).toBe(UsagePricingMethod.CONFIGURED);
    expect(meteredRecordedFallback.apiEquivUsd).toBeCloseTo(0.42, 6);

    const subscriptionCall = engine.priceEvent({
      source: 'lilka',
      rawModel: 'gpt-5',
      billingCategory: UsageBillingCategory.SUBSCRIPTION,
      configuredPricing: { pricePerMTokensIn: 0, pricePerMTokensOut: 0 },
      inputTokens: 1_000_000,
      outputTokens: 500_000,
    });
    expect(subscriptionCall.pricingMethod).toBe(UsagePricingMethod.OPENROUTER_EXACT);
    expect(subscriptionCall.apiEquivUsd).toBeCloseTo(6, 6);
  });

  it('applies user aliases over exact/default aliases, supports cursor_retail, and returns unpriced cleanly', () => {
    const engine = service.createEngine(SAMPLE_CATALOG, [...defaultAliases, { pattern: 'kiro:auto', targetModelId: 'openai/gpt-5', isDefault: false }]);

    const userOverride = engine.priceEvent({
      source: 'kiro',
      rawModel: 'auto',
      billingCategory: UsageBillingCategory.ENTERPRISE,
      inputTokens: 500_000,
      outputTokens: 100_000,
    });
    expect(userOverride.resolvedModel).toBe('openai/gpt-5');
    expect(userOverride.pricingMethod).toBe(UsagePricingMethod.ALIAS_REFERENCE);
    expect(userOverride.apiEquivUsd).toBeCloseTo(1.8, 6);

    const cursorRetail = engine.priceEvent({
      source: 'cursor',
      rawModel: 'composer-1',
      billingCategory: UsageBillingCategory.ENTERPRISE,
      providerCostUsd: 1.35,
      inputTokens: 50_000,
      outputTokens: 10_000,
    });
    expect(cursorRetail.pricingMethod).toBe(UsagePricingMethod.CURSOR_RETAIL);
    expect(cursorRetail.resolvedModel).toBe('cursor:composer-1');
    expect(cursorRetail.apiEquivUsd).toBeCloseTo(1.35, 6);

    const unpriced = engine.priceEvent({
      source: 'lilka',
      rawModel: 'totally-unknown-custom-model-xyz',
      billingCategory: UsageBillingCategory.UNKNOWN,
      inputTokens: 10_000,
      outputTokens: 5_000,
    });
    expect(unpriced).toEqual({
      resolvedModel: null,
      pricingMethod: UsagePricingMethod.UNPRICED,
      apiEquivUsd: 0,
    });
  });

  it('exposes $/1M model rate summaries and excludes free entries from listPaidModels', () => {
    const engine = service.createEngine(SAMPLE_CATALOG, defaultAliases);
    const rate = engine.getModelRateSummary('anthropic/claude-sonnet-4.5');
    expect(rate).toEqual({
      modelId: 'anthropic/claude-sonnet-4.5',
      name: 'Claude Sonnet 4.5',
      promptPerMillion: 3,
      completionPerMillion: 15,
      cacheReadPerMillion: 0.3,
      cacheWritePerMillion: 3.75,
    });

    const paidModels = engine.listPaidModels();
    expect(paidModels.some((m) => m.modelId.endsWith(':free'))).toBe(false);
    expect(paidModels.map((m) => m.modelId)).toContain('anthropic/claude-sonnet-4.5');
  });
});
