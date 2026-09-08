import { expect, it } from 'bun:test';
import { GenerationMetrics } from '@/server/lilka/messages/domain/services/generation-metrics';

it('measures provider output across steps without queue, tool wait or character estimates', () => {
  let now = 5000;
  const metrics = new GenerationMetrics(() => now);
  metrics.sent();
  now = 5200;
  metrics.capture({ type: 'start-step' });
  metrics.capture({ type: 'text-delta', text: 'a very long string does not imply many tokens' });
  now = 6200;
  metrics.capture({ type: 'tool-input-delta', id: 'one', delta: '{}' });
  metrics.capture({ type: 'tool-call', toolCallId: 'one' });
  now = 16200;
  metrics.capture({ type: 'tool-result' });
  metrics.capture({ type: 'finish-step', usage: { outputTokens: 20 } });
  now = 18000;
  metrics.capture({ type: 'start-step' });
  metrics.capture({ type: 'reasoning-delta', text: 'x' });
  now = 19000;
  metrics.capture({ type: 'text-delta', text: 'y' });
  metrics.capture({ type: 'finish-step', usage: { outputTokens: 40 } });
  expect(metrics.result()).toMatchObject({
    timeToFirstDeltaMs: 200,
    outputTokens: 60,
    generationIntervalMs: 2000,
    outputTokensPerSecond: 30,
    measuredSteps: 2,
  });
});

it('keeps absent, instantaneous, unmeasured tool arguments and cancelled data unavailable', () => {
  for (const kind of ['absent', 'short', 'tool', 'cancelled', 'parallel']) {
    let now = 0;
    const metrics = new GenerationMetrics(() => now);
    metrics.sent();
    now = 10;
    metrics.capture({ type: 'start-step' });
    metrics.capture({ type: 'text-delta', text: 'hello' });
    if (kind !== 'short') {
      now = 50;
      metrics.capture({ type: 'text-delta', text: 'world' });
    }
    if (kind === 'parallel') {
      metrics.capture({ type: 'tool-input-delta', id: 'one', delta: '{}' });
      metrics.capture({ type: 'tool-call', toolCallId: 'one' });
    }
    if (kind === 'tool' || kind === 'parallel') metrics.capture({ type: 'tool-call', toolCallId: 'two' });
    if (kind !== 'cancelled') metrics.capture({ type: 'finish-step', ...(kind === 'absent' ? {} : { usage: { outputTokens: 4 } }) });
    expect(metrics.result().outputTokensPerSecond).toBeUndefined();
    expect(metrics.result().timeToFirstDeltaMs).toBe(10);
  }
  expect(new GenerationMetrics().result().timeToFirstDeltaMs).toBeUndefined();
});
