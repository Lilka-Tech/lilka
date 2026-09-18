import { describe, expect, test } from 'bun:test';
import {
  type BenchmarkReport,
  BenchmarkReportSchema,
  runCognitiveRuntimeBenchmark,
} from '@/server/lilka/cognitive-runtime/benchmark/cognitive-runtime-benchmark';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';

describe('cognitiveRuntimeBenchmark', () => {
  test('fixture run produces a report that validates against the JSON schema', async () => {
    const report = await runCognitiveRuntimeBenchmark();

    // Round-trip through JSON to guarantee the report is plain, serializable data
    // (the "reproducible script" contract: safe to `console.log(JSON.stringify(report))`).
    const roundTripped = JSON.parse(JSON.stringify(report)) as BenchmarkReport;
    expect(() => BenchmarkReportSchema.parse(roundTripped)).not.toThrow();
  });

  test('covers none/shadow/authority modes for every fixture scenario', async () => {
    const report = await runCognitiveRuntimeBenchmark();
    const modesByScenarioName = new Map<string, Set<string>>();
    for (const scenario of report.scenarios) {
      const modes = modesByScenarioName.get(scenario.name) ?? new Set<string>();
      modes.add(scenario.mode);
      modesByScenarioName.set(scenario.name, modes);
    }

    expect(modesByScenarioName.size).toBeGreaterThan(0);
    for (const modes of modesByScenarioName.values()) {
      expect(modes).toEqual(new Set([DecisionMode.NONE, DecisionMode.SHADOW, DecisionMode.AUTHORITY]));
    }

    // `none` mode never invokes System 1 — it is the System-2-only baseline.
    expect(report.scenarios.filter((item) => item.mode === DecisionMode.NONE).every((item) => !item.system1Called)).toBe(true);
  });

  test('reports latency percentiles, S1/S2 call counts, divergence rate, and fallback rate', async () => {
    const report = await runCognitiveRuntimeBenchmark();

    expect(report.summary.latencyMs.p95).toBeGreaterThanOrEqual(report.summary.latencyMs.p50);
    expect(report.summary.system1Calls).toBeGreaterThan(0);
    expect(report.summary.system2Calls).toBeGreaterThan(0);
    expect(report.summary.divergenceRate).toBeGreaterThanOrEqual(0);
    expect(report.summary.divergenceRate).toBeLessThanOrEqual(1);
    expect(report.summary.fallbackRate).toBeGreaterThanOrEqual(0);
    expect(report.summary.fallbackRate).toBeLessThanOrEqual(1);
    expect(report.summary.tokenEstimate.system2).toBe(report.summary.system2Calls * 800);
  });

  test('authority mode falls back to System 2 for low-confidence or escalated decisions', async () => {
    const report = await runCognitiveRuntimeBenchmark();
    const authorityScenarios = report.scenarios.filter((item) => item.mode === DecisionMode.AUTHORITY);

    const lowConfidence = authorityScenarios.find((item) => item.name === 'low-confidence tool pick');
    const escalation = authorityScenarios.find((item) => item.name === 'deliberative escalation');
    expect(lowConfidence?.fallbackTriggered).toBe(true);
    expect(escalation?.fallbackTriggered).toBe(true);

    const obvious = authorityScenarios.find((item) => item.name === 'obvious tool selection');
    expect(obvious?.fallbackTriggered).toBe(false);
    expect(report.summary.fallbackRate).toBeGreaterThan(0);
  });

  test('accepts a custom fixture list, keeping the harness reusable for other scenario suites', async () => {
    const report = await runCognitiveRuntimeBenchmark([
      {
        name: 'custom scenario',
        goal: 'custom goal',
        tools: [{ name: 'grep', description: 'Search code' }],
        system2ToolChoice: 'grep',
        fakeConfig: { routingAction: 'INVOKE_TOOL', toolName: 'grep', confidence: 0.99 },
      },
    ]);

    expect(report.scenarios).toHaveLength(3); // one fixture × 3 modes
    expect(new Set(report.scenarios.map((item) => item.name))).toEqual(new Set(['custom scenario']));
    expect(() => BenchmarkReportSchema.parse(JSON.parse(JSON.stringify(report)))).not.toThrow();
  });
});
