import { GenerationMetricsSchema } from '@/server/shared/schemas/generation-metrics.schema';
/** Request wall time covers preparation and tools, independently of provider token telemetry. */
export class ObservedGenerationMetrics {
  private readonly startedAt: number;
  private firstTokenAt?: number;
  private characters = 0;

  constructor(
    private readonly now: () => number = Date.now,
    requestedAt?: number,
  ) {
    const current = now();
    this.startedAt = typeof requestedAt === 'number' && Number.isFinite(requestedAt) && requestedAt <= current ? requestedAt : current;
  }

  capture(chunk: { type: string; text?: string }) {
    if ((chunk.type !== 'text-delta' && chunk.type !== 'reasoning-delta') || !chunk.text) return;
    this.firstTokenAt ??= this.now();
    this.characters += chunk.text.length;
  }

  result(existing?: unknown) {
    const parsed = GenerationMetricsSchema.safeParse(existing);
    const measured = parsed.success && parsed.data.source === 'lilka-observed-ai-stream' ? parsed.data : undefined;
    return {
      ...measured,
      version: 1 as const,
      source: measured?.source ?? ('lilka-observed-generation' as const),
      tokenSource: measured?.tokenSource ?? ('text-estimate' as const),
      requestDurationMs: Math.max(0, this.now() - this.startedAt),
      ...(this.firstTokenAt !== undefined ? { requestTimeToFirstTokenMs: Math.max(0, this.firstTokenAt - this.startedAt) } : {}),
      ...(this.characters ? { estimatedOutputTokens: Math.ceil(this.characters / 4) } : {}),
    };
  }
}
