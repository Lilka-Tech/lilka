import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionModelRegistryService } from '@/server/lilka/cognitive-runtime/application/services/decision-model-registry.service';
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

describe('DecisionOrchestratorService', () => {
  test('shouldRunShadow is false for legacy agents', () => {
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      {} as DecisionModelRegistryService,
      new DecisionTelemetryService(),
      { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never,
    );

    expect(orchestrator.shouldRunShadow(baseAgent())).toBe(false);
    expect(orchestrator.shouldRunShadow(baseAgent({ decisionMode: DecisionMode.SHADOW }))).toBe(false);
    expect(orchestrator.shouldParticipate(baseAgent())).toBe(false);
    expect(orchestrator.shouldParticipate(baseAgent({ decisionMode: DecisionMode.SHADOW, decisionModelId: 'dm-1' as never }))).toBe(true);
  });

  test('runShadowDecision records hypothetical tool choice', async () => {
    const fake = new FakeDecisionModelAdapter();
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'fake',
          backendKind: DecisionBackendKind.FAKE,
          externalModelId: 'fake-deterministic',
          supportsSpeculativeFanOut: true,
          config: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep' },
        },
        adapter: fake,
      }),
    } as unknown as DecisionModelRegistryService;

    const events: string[] = [];
    const telemetry = {
      recordRequested: async () => {
        events.push('requested');
      },
      recordCompleted: async () => {
        events.push('completed');
      },
      recordError: async () => {
        events.push('error');
      },
      recordStale: async () => {
        events.push('stale');
      },
      recordShadowDivergence: async () => {
        events.push('divergence');
      },
      recordFallbackSystem2: async () => {
        events.push('fallback');
      },
      recordAuthorityMaterialized: async () => {
        events.push('materialized');
      },
      recordAuthoritySkipped: async () => {
        events.push('skipped');
      },
    } as unknown as DecisionTelemetryService;

    const orchestrator = new DecisionOrchestratorService(new RuntimeStateBuilderService(), new DecisionCandidateBuilderService(), registry, telemetry, {
      warn: () => {},
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never);

    const shadow = await orchestrator.runShadowDecision({
      agent: baseAgent({ decisionMode: DecisionMode.SHADOW, decisionModelId: 'dm-1' as never }),
      goal: 'search code',
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    });

    expect(shadow?.result.selectedToolName).toBe('grep');
    expect(events).toEqual(['requested', 'completed', 'skipped']);

    const divergence = orchestrator.compareWithActualTool(shadow!, 'read_file');
    expect(divergence.match).toBe(false);
    expect(divergence.shadowToolName).toBe('grep');
    expect(divergence.actualToolName).toBe('read_file');
  });

  test('runDomainCycle falls back when confidence is below threshold', async () => {
    const fake = new FakeDecisionModelAdapter();
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'fake',
          backendKind: DecisionBackendKind.FAKE,
          externalModelId: 'fake-deterministic',
          supportsSpeculativeFanOut: true,
          config: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.1 },
        },
        adapter: fake,
      }),
    } as unknown as DecisionModelRegistryService;

    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never,
    );

    const state = new RuntimeStateBuilderService().build({
      agent: baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never, decisionPolicy: { thresholds: { default: 0.99 } } }),
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    });

    const outcome = await orchestrator.runDomainCycle({
      agent: baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never, decisionPolicy: { thresholds: { default: 0.99 } } }),
      domain: 'tool_routing',
      state,
    });

    expect(outcome?.fallbackSystem2).toBe(true);
    expect(outcome?.materialized).toBe(false);
  });
});
