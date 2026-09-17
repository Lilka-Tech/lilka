import { expect, it } from 'bun:test';
import { resolveGenerationMetrics } from '@/client/lilka/components/molecules/AgentMsg/resolve-generation-metrics';

it('estimates historical output and average from response text and saved duration', () => {
  expect(resolveGenerationMetrics({ streaming: false, outputText: 'x'.repeat(400), duration: '20s' })).toMatchObject({
    output: 100,
    rate: 5,
    estimatedOutput: true,
    estimatedRate: true,
    firstToken: undefined,
    rateBasis: 'recorded',
  });
});
it('uses provider output ahead of character estimates and request duration for ACP fallback', () => {
  expect(
    resolveGenerationMetrics({
      streaming: false,
      outputText: 'x',
      usage: { outputTokens: 200 },
      telemetry: { version: 1, source: 'lilka-observed-generation', requestDurationMs: 10000, requestTimeToFirstTokenMs: 1500, estimatedOutputTokens: 50 },
    }),
  ).toMatchObject({ output: 200, rate: 20, estimatedOutput: false, firstToken: 1500, rateBasis: 'request' });
});
it('preserves emission averages and does not invent timings, tokens or rates', () => {
  expect(
    resolveGenerationMetrics({
      streaming: false,
      telemetry: { version: 1, source: 'lilka-observed-ai-stream', outputTokens: 60, generationIntervalMs: 2000 },
      duration: '30s',
    }),
  ).toMatchObject({ rate: 30, estimatedRate: false });
  expect(resolveGenerationMetrics({ streaming: false, outputText: 'text', duration: '0s' }).rate).toBeUndefined();
  expect(resolveGenerationMetrics({ streaming: false }).output).toBeUndefined();
  expect(resolveGenerationMetrics({ streaming: false, usage: { outputTokens: 0 }, duration: '10s' })).toMatchObject({
    output: 0,
    rate: 0,
    estimatedOutput: false,
  });
  expect(resolveGenerationMetrics({ streaming: true, usage: { outputTokens: 100 }, duration: '10s' }).rate).toBeUndefined();
});
