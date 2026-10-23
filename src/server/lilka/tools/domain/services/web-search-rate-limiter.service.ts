import { Injectable } from '@nestjs/common';
import type { ToolExecutionScope } from '../types/tool.types';

@Injectable()
export class WebSearchRateLimiterService {
  private readonly buckets = new Map<string, number[]>();

  assertWithinLimit(scope: ToolExecutionScope | undefined, limitPerMinute: number): void {
    const key = scope?.memoryPrincipal?.trim() || scope?.conversationId?.trim() || 'global';
    const now = Date.now();
    const windowStart = now - 60_000;
    const timestamps = (this.buckets.get(key) ?? []).filter((t) => t > windowStart);
    if (timestamps.length >= limitPerMinute) {
      throw Object.assign(new Error('Web search rate limit exceeded. Retry in a minute.'), { code: 'rate_limited' as const });
    }
    timestamps.push(now);
    this.buckets.set(key, timestamps);
  }

  /** Test helper */
  reset(): void {
    this.buckets.clear();
  }
}
