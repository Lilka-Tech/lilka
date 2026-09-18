import { describe, expect, test } from 'bun:test';
import { runCognitiveRuntimeBenchmark } from '@/server/lilka/cognitive-runtime/benchmark/cognitive-runtime-benchmark';

describe('cognitiveRuntimeBenchmark', () => {
  test('compares system2-only vs shadow metrics structurally', async () => {
    const report = await runCognitiveRuntimeBenchmark();
    expect(report.scenarios.length).toBeGreaterThan(0);
    expect(report.summary).toHaveProperty('system2OnlyCalls');
    expect(report.summary).toHaveProperty('shadowDecisionCalls');
    for (const scenario of report.scenarios) {
      expect(scenario).toHaveProperty('name');
      expect(scenario).toHaveProperty('system2ToolChoice');
      expect(scenario).toHaveProperty('shadowToolChoice');
      expect(scenario).toHaveProperty('match');
    }
  });
});
