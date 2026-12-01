import { expect, it } from 'bun:test';
import { ObservedGenerationMetrics } from '@/server/lilka/messages/domain/services/observed-generation-metrics';
import { GenerationMetricsSchema } from '@/server/shared/schemas/generation-metrics.schema';

it('measures request latency including preparation, ignores tools and subagents for first token', () => {
  let now = 1000;
  const tracker = new ObservedGenerationMetrics(() => now, 500);
  now = 1800;
  tracker.capture({ type: 'tool-result', text: 'ignored' });
  tracker.capture({ type: 'subagent-text-delta', text: 'ignored' });
  tracker.capture({ type: 'text-delta', text: '' });
  expect(tracker.result().requestTimeToFirstTokenMs).toBeUndefined();
  now = 2000;
  tracker.capture({ type: 'reasoning-delta', text: 'abcdefgh' });
  now = 3000;
  tracker.capture({ type: 'text-delta', text: 'ijklmnop' });
  now = 4500;
  expect(tracker.result()).toMatchObject({ requestTimeToFirstTokenMs: 1500, requestDurationMs: 4000, estimatedOutputTokens: 4 });
  expect(GenerationMetricsSchema.parse(tracker.result()).estimatedOutputTokens).toBe(4);
});

it('retains provider telemetry alongside fallback observations', () => {
  let now = 0;
  const tracker = new ObservedGenerationMetrics(() => now);
  tracker.capture({ type: 'text-delta', text: 'hello' });
  now = 1000;
  const previous = { version: 1, source: 'lilka-observed-ai-stream', tokenSource: 'provider-step-usage', outputTokens: 80, generationIntervalMs: 500 };
  expect(tracker.result(previous)).toMatchObject({ ...previous, estimatedOutputTokens: 2, requestTimeToFirstTokenMs: 0, requestDurationMs: 1000 });
});
