import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import { ROUTING_ACTION_INVOKE_TOOL } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { FakeDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/fake-decision-model.adapter';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';

function baseAgent(overrides: Partial<AgentEntity> = {}): AgentEntity {
  return {
    id: 'agent-1' as never,
    type: AgentType.INTERNAL,
    name: 'Test Agent',
    description: '',
    executionSequence: [],
    toolUseMode: AgentCapabilityMode.DIRECT,
    skillUseMode: AgentCapabilityMode.DIRECT,
    mcpUseMode: AgentCapabilityMode.DIRECT,
    toolExecutionMode: ToolExecutionMode.SYNC,
    injectSkillMarkdown: false,
    injectKnowledgeContext: false,
    fallbackModelIds: [],
    fallbackAcpProviderIds: [],
    scopeType: AgentScopeType.GLOBAL,
    contextStrategy: AgentContextStrategy.SLIDING_WINDOW,
    knowledgeLabIds: [],
    decisionMode: DecisionMode.NONE,
    ...overrides,
  } as AgentEntity;
}

describe('CognitiveRuntimeTurnCoordinator', () => {
  test('prepareTurn skips when agent has no System 1 configured', async () => {
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      {} as never,
      new DecisionTelemetryService(),
      { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never,
    );
    const coordinator = new CognitiveRuntimeTurnCoordinator(orchestrator, new DecisionTelemetryService());
    const result = await coordinator.prepareTurn({
      agent: baseAgent(),
      availableTools: [],
      toolPermissionCount: 0,
    });
    expect(result.shadowRecords).toEqual([]);
  });

  test('prepareTurn collects shadow records in shadow mode', async () => {
    const fake = new FakeDecisionModelAdapter();
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'fake',
          backendKind: DecisionBackendKind.FAKE,
          externalModelId: 'fake-deterministic',
          supportsSpeculativeFanOut: true,
          config: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.95 },
        },
        adapter: fake,
      }),
    } as never;

    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never,
    );
    const coordinator = new CognitiveRuntimeTurnCoordinator(orchestrator, new DecisionTelemetryService());

    const result = await coordinator.prepareTurn({
      agent: baseAgent({
        decisionMode: DecisionMode.SHADOW,
        decisionModelId: 'dm-1' as never,
        decisionPolicy: { enabledDomains: ['tool_routing'] },
      }),
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    });

    expect(result.shadowRecords.length).toBeGreaterThan(0);
    expect(result.materializedToolRouting).toBeUndefined();
  });

  test('prepareTurn materializes tool routing in authority mode', async () => {
    const fake = new FakeDecisionModelAdapter();
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'fake',
          backendKind: DecisionBackendKind.FAKE,
          externalModelId: 'fake-deterministic',
          supportsSpeculativeFanOut: true,
          config: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.95 },
        },
        adapter: fake,
      }),
    } as never;

    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never,
    );
    const coordinator = new CognitiveRuntimeTurnCoordinator(orchestrator, new DecisionTelemetryService());

    const result = await coordinator.prepareTurn({
      agent: baseAgent({
        decisionMode: DecisionMode.AUTHORITY,
        decisionModelId: 'dm-1' as never,
        decisionPolicy: { enabledDomains: ['tool_routing'], thresholds: { default: 0.5 } },
      }),
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    });

    expect(result.materializedToolRouting?.toolName).toBe('grep');
    expect(result.materializedToolRouting?.skipLlmToolSelection).toBe(true);
  });
});
