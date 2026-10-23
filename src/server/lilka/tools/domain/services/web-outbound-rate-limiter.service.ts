import { Injectable } from '@nestjs/common';
import type { ToolExecutionScope } from '../types/tool.types';

export type WebOutboundRateBucket = 'web_search' | 'web_fetch';

@Injectable()
export class WebOutboundRateLimiterService {
  private readonly buckets = new Map<string, number[]>();

  assertWithinLimit(scope: ToolExecutionScope | undefined, limitPerMinute: number, bucket: WebOutboundRateBucket): void {
    const principal = scope?.memoryPrincipal?.trim() || scope?.conversationId?.trim() || 'global';
    const key = `${bucket}:${principal}`;
    const now = Date.now();
    const windowStart = now - 60_000;
    const timestamps = (this.buckets.get(key) ?? []).filter((t) => t > windowStart);
    if (timestamps.length >= limitPerMinute) {
      throw Object.assign(new Error('Web outbound rate limit exceeded. Retry in a minute.'), { code: 'rate_limited' as const });
    }
    timestamps.push(now);
    this.buckets.set(key, timestamps);
  }

  reset(): void {
    this.buckets.clear();
  }
}
