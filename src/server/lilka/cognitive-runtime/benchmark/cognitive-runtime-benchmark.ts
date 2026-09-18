import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { DecisionCandidateBuilderService } from '../domain/services/decision-candidate-builder.service';
import { RuntimeStateBuilderService } from '../domain/services/runtime-state-builder.service';
import { DECISION_DOMAIN_TOOL_ROUTING, ROUTING_ACTION_INVOKE_TOOL, ROUTING_ACTION_SYSTEM_2, type RuntimeStateSnapshot } from '../domain/types/decision.types';
import { FakeDecisionModelAdapter } from '../outbound/adapters/fake-decision-model.adapter';

export type BenchmarkScenario = {
  name: string;
  system2ToolChoice?: string;
  shadowToolChoice?: string;
  shadowRoutingAction?: string;
  match: boolean;
  shadowDurationMs: number;
};

export type BenchmarkReport = {
  scenarios: BenchmarkScenario[];
  summary: {
    system2OnlyCalls: number;
    shadowDecisionCalls: number;
    matches: number;
    mismatches: number;
    avgShadowDurationMs: number;
  };
};

const SCENARIOS: Array<{
  name: string;
  goal: string;
  tools: Array<{ name: string; description: string }>;
  system2ToolChoice?: string;
  fakeConfig: Record<string, unknown>;
}> = [
  {
    name: 'obvious tool selection',
    goal: 'search for auth service in codebase',
    tools: [
      { name: 'grep', description: 'Search code' },
      { name: 'read_file', description: 'Read file' },
    ],
    system2ToolChoice: 'grep',
    fakeConfig: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep' },
  },
  {
    name: 'read vs search',
    goal: 'open package.json',
    tools: [
      { name: 'grep', description: 'Search code' },
      { name: 'read_file', description: 'Read file' },
    ],
    system2ToolChoice: 'read_file',
    fakeConfig: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'read_file' },
  },
  {
    name: 'deliberative escalation',
    goal: 'what architecture should we choose for this greenfield system?',
    tools: [{ name: 'grep', description: 'Search code' }],
    system2ToolChoice: undefined,
    fakeConfig: { routingAction: ROUTING_ACTION_SYSTEM_2 },
  },
];

export async function runCognitiveRuntimeBenchmark(): Promise<BenchmarkReport> {
  const stateBuilder = new RuntimeStateBuilderService();
  const candidateBuilder = new DecisionCandidateBuilderService();
  const fake = new FakeDecisionModelAdapter();

  const scenarios: BenchmarkScenario[] = [];

  for (const scenario of SCENARIOS) {
    const state: RuntimeStateSnapshot = stateBuilder.build({
      agent: {
        id: 'bench-agent' as never,
        toolUseMode: AgentCapabilityMode.DIRECT,
      } as never,
      goal: scenario.goal,
      availableTools: scenario.tools,
      toolPermissionCount: scenario.tools.length,
    });

    const space = candidateBuilder.buildToolRoutingSpace(state);
    const shadow = await fake.decide({
      domain: DECISION_DOMAIN_TOOL_ROUTING,
      state,
      space,
      backendConfig: scenario.fakeConfig,
    });

    const match =
      scenario.system2ToolChoice === undefined ? shadow.routingAction === ROUTING_ACTION_SYSTEM_2 : shadow.selectedToolName === scenario.system2ToolChoice;

    scenarios.push({
      name: scenario.name,
      system2ToolChoice: scenario.system2ToolChoice,
      shadowToolChoice: shadow.selectedToolName,
      shadowRoutingAction: shadow.routingAction,
      match,
      shadowDurationMs: shadow.durationMs,
    });
  }

  const matches = scenarios.filter((item) => item.match).length;
  const avgShadowDurationMs = scenarios.reduce((sum, item) => sum + item.shadowDurationMs, 0) / scenarios.length;

  return {
    scenarios,
    summary: {
      system2OnlyCalls: scenarios.length,
      shadowDecisionCalls: scenarios.length,
      matches,
      mismatches: scenarios.length - matches,
      avgShadowDurationMs,
    },
  };
}
