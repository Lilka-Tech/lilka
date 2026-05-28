import type { DomainLanguageModelUsage } from '../types/message-generation.type';

export class LanguageModelUsageHelper {
  static add(base?: DomainLanguageModelUsage, next?: DomainLanguageModelUsage): DomainLanguageModelUsage | undefined {
    if (!base) return next;
    if (!next) return base;

    return {
      inputTokens: this.addTokenCounts(base.inputTokens, next.inputTokens),
      outputTokens: this.addTokenCounts(base.outputTokens, next.outputTokens),
      totalTokens: this.addTokenCounts(base.totalTokens, next.totalTokens),
      promptTokens: this.addTokenCounts(base.promptTokens, next.promptTokens),
      completionTokens: this.addTokenCounts(base.completionTokens, next.completionTokens),
      reasoningTokens: this.addTokenCounts(base.reasoningTokens, next.reasoningTokens),
      cachedInputTokens: this.addTokenCounts(base.cachedInputTokens, next.cachedInputTokens),
    };
  }

  private static addTokenCounts(a?: number, b?: number): number | undefined {
    return a == null && b == null ? undefined : (a ?? 0) + (b ?? 0);
  }
}
