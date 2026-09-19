import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import type { DecisionModelContract } from '@/server/lilka/cognitive-runtime/domain/contracts/decision-model.contract';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import {
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_TOOL_ROUTING,
  type DecisionResult,
  ROUTING_ACTION_INVOKE_TOOL,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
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

  test('prepareTurn does not materialize tool routing when confidence is below threshold', async () => {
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
        decisionPolicy: { enabledDomains: ['tool_routing'], thresholds: { default: 0.99 } },
      }),
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    });

    expect(result.materializedToolRouting).toBeUndefined();
    expect(result.shadowRecords).toHaveLength(1);
  });

  test('prepareTurn exposes gated knowledge chunk ids from an authority-mode knowledge_gate decision', async () => {
    const customAdapter: DecisionModelContract = {
      supportsSpeculativeFanOut: () => true,
      decide: async (request) => {
        const result: DecisionResult = {
          domain: request.domain,
          selections: request.space.questions.map((question) => ({
            questionId: question.id,
            candidateId: question.id === 'knowledge_chunk:chunk-2' ? 'IGNORE' : 'chunk:chunk-1',
            label: 'chunk-1',
          })),
          selectedChunkIds: request.domain === DECISION_DOMAIN_KNOWLEDGE_GATE ? ['chunk-1'] : undefined,
          confidence: 0.95,
          backend: DecisionBackendKind.FAKE,
          durationMs: 1,
        };
        return result;
      },
    };
    const registry = {
      resolve: async () => ({
        entity: { id: 'dm-1', name: 'custom', backendKind: DecisionBackendKind.FAKE, externalModelId: 'custom', supportsSpeculativeFanOut: true },
        adapter: customAdapter,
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
        decisionPolicy: { enabledDomains: ['knowledge_gate'], thresholds: { default: 0.5 } },
      }),
      availableTools: [],
      knowledgeCandidates: [
        { chunkId: 'chunk-1' as never, score: 0.9, sourceTitle: 'Doc A' },
        { chunkId: 'chunk-2' as never, score: 0.4, sourceTitle: 'Doc B' },
      ],
      toolPermissionCount: 0,
    });

    expect(result.gatedKnowledgeChunkIds).toEqual(['chunk-1']);
  });

  test('prepareTurn does not gate knowledge chunks in shadow mode', async () => {
    const customAdapter: DecisionModelContract = {
      supportsSpeculativeFanOut: () => true,
      decide: async (request) => {
        const result: DecisionResult = {
          domain: request.domain,
          selections: [{ questionId: 'knowledge_gate', candidateId: 'chunk:chunk-1', label: 'chunk-1' }],
          selectedChunkIds: ['chunk-1'],
          confidence: 0.95,
          backend: DecisionBackendKind.FAKE,
          durationMs: 1,
        };
        return result;
      },
    };
    const registry = {
      resolve: async () => ({
        entity: { id: 'dm-1', name: 'custom', backendKind: DecisionBackendKind.FAKE, externalModelId: 'custom', supportsSpeculativeFanOut: true },
        adapter: customAdapter,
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
        decisionPolicy: { enabledDomains: ['knowledge_gate'] },
      }),
      availableTools: [],
      knowledgeCandidates: [{ chunkId: 'chunk-1' as never, score: 0.9, sourceTitle: 'Doc A' }],
      toolPermissionCount: 0,
    });

    expect(result.gatedKnowledgeChunkIds).toBeUndefined();
    expect(result.shadowRecords.some((record) => record.domain === DECISION_DOMAIN_KNOWLEDGE_GATE)).toBe(true);
  });

  test('finalizeShadow compares the shadow tool prediction against what actually happened', async () => {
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

    const events: Array<{ match: boolean }> = [];
    const telemetry = {
      recordShadowDivergence: async ({ divergence }: { divergence: { match: boolean } }) => {
        events.push({ match: divergence.match });
      },
    } as unknown as DecisionTelemetryService;

    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never,
    );
    const coordinator = new CognitiveRuntimeTurnCoordinator(orchestrator, telemetry);

    const agent = baseAgent({
      decisionMode: DecisionMode.SHADOW,
      decisionModelId: 'dm-1' as never,
      decisionPolicy: { enabledDomains: ['tool_routing'] },
    });
    const prepared = await coordinator.prepareTurn({ agent, availableTools: [{ name: 'grep', description: 'search' }], toolPermissionCount: 1 });

    await coordinator.finalizeShadow({ agent, shadowRecords: prepared.shadowRecords, actualToolName: 'grep' });
    await coordinator.finalizeShadow({ agent, shadowRecords: prepared.shadowRecords, actualToolName: 'read_file' });

    expect(events).toEqual([{ match: true }, { match: false }]);
  });

  test('finalizeShadow is a no-op outside shadow mode', async () => {
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      {} as never,
      new DecisionTelemetryService(),
      { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never,
    );
    let called = false;
    const telemetry = {
      recordShadowDivergence: async () => {
        called = true;
      },
    } as unknown as DecisionTelemetryService;
    const coordinator = new CognitiveRuntimeTurnCoordinator(orchestrator, telemetry);

    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY });
    await coordinator.finalizeShadow({
      agent,
      shadowRecords: [
        {
          result: { domain: DECISION_DOMAIN_TOOL_ROUTING, selections: [], confidence: 1, backend: DecisionBackendKind.FAKE, durationMs: 1 } as DecisionResult,
          space: {} as never,
          state: {} as never,
          domain: DECISION_DOMAIN_TOOL_ROUTING,
        },
      ],
      actualToolName: 'grep',
    });

    expect(called).toBe(false);
  });
});
