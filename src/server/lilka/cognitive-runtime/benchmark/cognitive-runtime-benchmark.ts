import { z } from 'zod';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { DecisionCandidateBuilderService } from '../domain/services/decision-candidate-builder.service';
import { RuntimeStateBuilderService } from '../domain/services/runtime-state-builder.service';
import { DECISION_DOMAIN_TOOL_ROUTING, ROUTING_ACTION_INVOKE_TOOL, ROUTING_ACTION_SYSTEM_2, type RuntimeStateSnapshot } from '../domain/types/decision.types';
import { FakeDecisionModelAdapter } from '../outbound/adapters/fake-decision-model.adapter';

/**
 * Reproducible benchmark harness (P10 / CR-26, CR-27): runs fixture goal scenarios
 * across `none` / `shadow` / `authority` decisionMode configurations and reports
 * comparable metrics — see spec.md "Observability (complete)" benchmark export table.
 */

/** Simulated System 2 (generative) decision latency for the baseline / fallback path. */
const SYSTEM2_SIMULATED_LATENCY_MS = 15;
/** Below this confidence, authority mode falls back to System 2 instead of materializing. */
const AUTHORITY_CONFIDENCE_THRESHOLD = 0.7;
/** Rough token cost of a System 2 tool-routing turn, for the token estimate metric. */
const SYSTEM2_TOKENS_PER_CALL = 800;

export const BenchmarkScenarioResultSchema = z.object({
  name: z.string(),
  mode: z.enum(DecisionMode),
  system2ToolChoice: z.string().optional(),
  system1ToolChoice: z.string().optional(),
  system1RoutingAction: z.string().optional(),
  system1Confidence: z.number().min(0).max(1).optional(),
  match: z.boolean(),
  fallbackTriggered: z.boolean(),
  system1Called: z.boolean(),
  system2Called: z.boolean(),
  durationMs: z.number().nonnegative(),
});
export type BenchmarkScenario = z.infer<typeof BenchmarkScenarioResultSchema>;

export const BenchmarkReportSchema = z.object({
  generatedAt: z.string(),
  scenarios: z.array(BenchmarkScenarioResultSchema),
  summary: z.object({
    taskSuccessRate: z.number().min(0).max(1),
    latencyMs: z.object({ p50: z.number().nonnegative(), p95: z.number().nonnegative() }),
    system1Calls: z.number().int().nonnegative(),
    system2Calls: z.number().int().nonnegative(),
    fallbackRate: z.number().min(0).max(1),
    divergenceRate: z.number().min(0).max(1),
    routingErrors: z.number().int().nonnegative(),
    tokenEstimate: z.object({ system2: z.number().int().nonnegative() }),
  }),
});
export type BenchmarkReport = z.infer<typeof BenchmarkReportSchema>;

type Fixture = {
  name: string;
  goal: string;
  tools: Array<{ name: string; description: string }>;
  /** Ground-truth tool choice a System-2-only run would make; undefined means System 2 would deliberate (no tool). */
  system2ToolChoice?: string;
  fakeConfig: Record<string, unknown>;
};

const FIXTURES: Fixture[] = [
  {
    name: 'obvious tool selection',
    goal: 'search for auth service in codebase',
    tools: [
      { name: 'grep', description: 'Search code' },
      { name: 'read_file', description: 'Read file' },
    ],
    system2ToolChoice: 'grep',
    fakeConfig: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.95 },
  },
  {
    name: 'read vs search',
    goal: 'open package.json',
    tools: [
      { name: 'grep', description: 'Search code' },
      { name: 'read_file', description: 'Read file' },
    ],
    system2ToolChoice: 'read_file',
    fakeConfig: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'read_file', confidence: 0.92 },
  },
  {
    name: 'deliberative escalation',
    goal: 'what architecture should we choose for this greenfield system?',
    tools: [{ name: 'grep', description: 'Search code' }],
    system2ToolChoice: undefined,
    fakeConfig: { routingAction: ROUTING_ACTION_SYSTEM_2, confidence: 0.4 },
  },
  {
    name: 'low-confidence tool pick',
    goal: 'find the config file, probably',
    tools: [{ name: 'grep', description: 'Search code' }],
    system2ToolChoice: 'grep',
    fakeConfig: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.5 },
  },
];

async function simulateSystem2Latency(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, SYSTEM2_SIMULATED_LATENCY_MS));
}

function percentile(sortedAscending: number[], fraction: number): number {
  if (sortedAscending.length === 0) return 0;
  const index = Math.min(sortedAscending.length - 1, Math.floor(fraction * sortedAscending.length));
  return sortedAscending[index];
}

async function runFixtureInMode(
  fixture: Fixture,
  mode: DecisionMode,
  deps: { stateBuilder: RuntimeStateBuilderService; candidateBuilder: DecisionCandidateBuilderService; fake: FakeDecisionModelAdapter },
): Promise<BenchmarkScenario> {
  const started = performance.now();
  const state: RuntimeStateSnapshot = deps.stateBuilder.build({
    agent: { id: 'bench-agent' as never, toolUseMode: AgentCapabilityMode.DIRECT } as never,
    goal: fixture.goal,
    availableTools: fixture.tools,
    toolPermissionCount: fixture.tools.length,
  });

  if (mode === DecisionMode.NONE) {
    await simulateSystem2Latency();
    return {
      name: fixture.name,
      mode,
      system2ToolChoice: fixture.system2ToolChoice,
      match: true, // System-2-only run is definitionally the ground truth for itself
      fallbackTriggered: false,
      system1Called: false,
      system2Called: true,
      durationMs: performance.now() - started,
    };
  }

  const space = deps.candidateBuilder.buildToolRoutingSpace(state);
  const decision = await deps.fake.decide({ domain: DECISION_DOMAIN_TOOL_ROUTING, state, space, backendConfig: fixture.fakeConfig });

  const match =
    fixture.system2ToolChoice === undefined ? decision.routingAction === ROUTING_ACTION_SYSTEM_2 : decision.selectedToolName === fixture.system2ToolChoice;
  const needsFallback = decision.routingAction === ROUTING_ACTION_SYSTEM_2 || (decision.confidence ?? 1) < AUTHORITY_CONFIDENCE_THRESHOLD;

  let system2Called = false;
  let fallbackTriggered = false;

  if (mode === DecisionMode.SHADOW) {
    // Shadow never changes execution authority — System 2 always runs as ground truth,
    // System 1 only runs alongside it for divergence telemetry.
    system2Called = true;
    await simulateSystem2Latency();
  } else if (mode === DecisionMode.AUTHORITY && needsFallback) {
    fallbackTriggered = true;
    system2Called = true;
    await simulateSystem2Latency();
  }

  return {
    name: fixture.name,
    mode,
    system2ToolChoice: fixture.system2ToolChoice,
    system1ToolChoice: decision.selectedToolName,
    system1RoutingAction: decision.routingAction,
    system1Confidence: decision.confidence,
    match,
    fallbackTriggered,
    system1Called: true,
    system2Called,
    durationMs: performance.now() - started,
  };
}

export async function runCognitiveRuntimeBenchmark(fixtures: Fixture[] = FIXTURES): Promise<BenchmarkReport> {
  const stateBuilder = new RuntimeStateBuilderService();
  const candidateBuilder = new DecisionCandidateBuilderService();
  const fake = new FakeDecisionModelAdapter();
  const deps = { stateBuilder, candidateBuilder, fake };

  const runs: Array<Promise<BenchmarkScenario>> = [];
  for (const mode of [DecisionMode.NONE, DecisionMode.SHADOW, DecisionMode.AUTHORITY]) {
    for (const fixture of fixtures) {
      runs.push(runFixtureInMode(fixture, mode, deps));
    }
  }
  const scenarios = await Promise.all(runs);

  const system1Calls = scenarios.filter((item) => item.system1Called).length;
  const system2Calls = scenarios.filter((item) => item.system2Called).length;
  const comparableScenarios = scenarios.filter((item) => item.mode !== DecisionMode.NONE);
  const divergenceRate = comparableScenarios.length > 0 ? comparableScenarios.filter((item) => !item.match).length / comparableScenarios.length : 0;
  const authorityScenarios = scenarios.filter((item) => item.mode === DecisionMode.AUTHORITY);
  const fallbackRate = authorityScenarios.length > 0 ? authorityScenarios.filter((item) => item.fallbackTriggered).length / authorityScenarios.length : 0;
  const taskSuccessRate = scenarios.length > 0 ? scenarios.filter((item) => item.match).length / scenarios.length : 0;
  const durationsAscending = scenarios.map((item) => item.durationMs).sort((a, b) => a - b);

  return {
    generatedAt: new Date().toISOString(),
    scenarios,
    summary: {
      taskSuccessRate,
      latencyMs: { p50: percentile(durationsAscending, 0.5), p95: percentile(durationsAscending, 0.95) },
      system1Calls,
      system2Calls,
      fallbackRate,
      divergenceRate,
      routingErrors: 0,
      tokenEstimate: { system2: system2Calls * SYSTEM2_TOKENS_PER_CALL },
    },
  };
}

// Reproducible CLI entry point: `bun run src/server/lilka/cognitive-runtime/benchmark/cognitive-runtime-benchmark.ts`
// (guarded so importing this module — e.g. from tests — never triggers stdout output).
if (typeof require !== 'undefined' && require.main === module) {
  runCognitiveRuntimeBenchmark()
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
    })
    .catch((error) => {
      console.error('cognitive-runtime benchmark failed:', error);
      process.exit(1);
    });
}
