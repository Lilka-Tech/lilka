import { CostStatus } from '../enums/ai/cost-status.enum';
import { ProviderBillingMode } from '../enums/ai/provider-billing-mode.enum';
import type { DomainLanguageModelUsage } from '../types/message-generation.type';

export type LanguageModelCostResult =
  | { status: CostStatus.LOCAL; amountUsd: 0 }
  | { status: CostStatus.CALCULATED; amountUsd: number }
  | { status: CostStatus.UNAVAILABLE; amountUsd: null };

export class LanguageModelUsageHelper {
  static add(base?: DomainLanguageModelUsage, next?: DomainLanguageModelUsage): DomainLanguageModelUsage | undefined {
    if (!base) return next;
    if (!next) return base;

    const costStatus = LanguageModelUsageHelper.mergeCostStatus(base.costStatus, next.costStatus);
    return {
      inputTokens: LanguageModelUsageHelper.addTokenCounts(base.inputTokens, next.inputTokens),
      outputTokens: LanguageModelUsageHelper.addTokenCounts(base.outputTokens, next.outputTokens),
      totalTokens: LanguageModelUsageHelper.addTokenCounts(base.totalTokens, next.totalTokens),
      promptTokens: LanguageModelUsageHelper.addTokenCounts(base.promptTokens, next.promptTokens),
      completionTokens: LanguageModelUsageHelper.addTokenCounts(base.completionTokens, next.completionTokens),
      reasoningTokens: LanguageModelUsageHelper.addTokenCounts(base.reasoningTokens, next.reasoningTokens),
      cachedInputTokens: LanguageModelUsageHelper.addTokenCounts(base.cachedInputTokens, next.cachedInputTokens),
      costUsd: costStatus === CostStatus.UNAVAILABLE ? undefined : LanguageModelUsageHelper.addTokenCounts(base.costUsd, next.costUsd),
      costStatus,
      contextWindow: next.contextWindow ?? base.contextWindow,
      effectiveContextWindow: next.effectiveContextWindow ?? base.effectiveContextWindow,
    };
  }

  static calculateCost(params: {
    billingMode?: ProviderBillingMode | null;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    promptTokens?: number;
    completionTokens?: number;
    cachedInputTokens?: number;
    pricePerMTokensIn?: number | null;
    pricePerMTokensOut?: number | null;
    pricePerMTokensCachedIn?: number | null;
  }): LanguageModelCostResult {
    if (params.billingMode === ProviderBillingMode.LOCAL) return { status: CostStatus.LOCAL, amountUsd: 0 };
    if (params.billingMode !== ProviderBillingMode.METERED) return { status: CostStatus.UNAVAILABLE, amountUsd: null };

    const inputTokens = params.inputTokens ?? params.promptTokens;
    const outputTokens = params.outputTokens ?? params.completionTokens;
    if (inputTokens == null || outputTokens == null) return { status: CostStatus.UNAVAILABLE, amountUsd: null };
    if (params.pricePerMTokensIn == null || params.pricePerMTokensOut == null) return { status: CostStatus.UNAVAILABLE, amountUsd: null };

    const cachedInputTokens = Math.min(inputTokens, Math.max(0, params.cachedInputTokens ?? 0));
    const uncachedInputTokens = inputTokens - cachedInputTokens;
    const cachedInputPrice = params.pricePerMTokensCachedIn ?? params.pricePerMTokensIn;
    const inputCost = (uncachedInputTokens / 1_000_000) * params.pricePerMTokensIn + (cachedInputTokens / 1_000_000) * cachedInputPrice;
    const outputCost = (outputTokens / 1_000_000) * params.pricePerMTokensOut;

    return { status: CostStatus.CALCULATED, amountUsd: inputCost + outputCost };
  }

  private static addTokenCounts(a?: number, b?: number): number | undefined {
    return a == null && b == null ? undefined : (a ?? 0) + (b ?? 0);
  }

  private static mergeCostStatus(
    a?: DomainLanguageModelUsage['costStatus'],
    b?: DomainLanguageModelUsage['costStatus'],
  ): DomainLanguageModelUsage['costStatus'] {
    if (!a) return b;
    if (!b) return a;
    if (a === CostStatus.UNAVAILABLE || b === CostStatus.UNAVAILABLE) return CostStatus.UNAVAILABLE;
    if (a === CostStatus.CALCULATED || b === CostStatus.CALCULATED) return CostStatus.CALCULATED;
    return CostStatus.LOCAL;
  }
}
