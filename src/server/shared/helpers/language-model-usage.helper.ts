import type { DomainLanguageModelUsage } from '../types/message-generation.type';

export class LanguageModelUsageHelper {
  static add(base?: DomainLanguageModelUsage, next?: DomainLanguageModelUsage): DomainLanguageModelUsage | undefined {
    if (!base) return next;
    if (!next) return base;

    return {
      inputTokens: LanguageModelUsageHelper.addTokenCounts(base.inputTokens, next.inputTokens),
      outputTokens: LanguageModelUsageHelper.addTokenCounts(base.outputTokens, next.outputTokens),
      totalTokens: LanguageModelUsageHelper.addTokenCounts(base.totalTokens, next.totalTokens),
      promptTokens: LanguageModelUsageHelper.addTokenCounts(base.promptTokens, next.promptTokens),
      completionTokens: LanguageModelUsageHelper.addTokenCounts(base.completionTokens, next.completionTokens),
      reasoningTokens: LanguageModelUsageHelper.addTokenCounts(base.reasoningTokens, next.reasoningTokens),
      cachedInputTokens: LanguageModelUsageHelper.addTokenCounts(base.cachedInputTokens, next.cachedInputTokens),
      costUsd: LanguageModelUsageHelper.addTokenCounts(base.costUsd, next.costUsd),
      contextWindow: next.contextWindow ?? base.contextWindow,
    };
  }

  static calculateCost(params: {
    inputTokens?: number;
    outputTokens?: number;
    pricePerMTokensIn?: number | null;
    pricePerMTokensOut?: number | null;
  }): number | undefined {
    const { inputTokens, outputTokens, pricePerMTokensIn, pricePerMTokensOut } = params;
    if (pricePerMTokensIn == null || pricePerMTokensOut == null) return undefined;

    const inputCost = ((inputTokens ?? 0) / 1_000_000) * pricePerMTokensIn;
    const outputCost = ((outputTokens ?? 0) / 1_000_000) * pricePerMTokensOut;

    return inputCost + outputCost;
  }

  private static addTokenCounts(a?: number, b?: number): number | undefined {
    return a == null && b == null ? undefined : (a ?? 0) + (b ?? 0);
  }
}
