import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import {
  CognitiveRuntimeTurnCoordinator,
  type TurnPrepareInput,
} from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import type { DecisionModelContract } from '@/server/lilka/cognitive-runtime/domain/contracts/decision-model.contract';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import {
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_TOOL_ROUTING,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  DECISION_DOMAINS,
  type DecisionRequest,
  type DecisionResult,
  ROUTING_ACTION_INVOKE_TOOL,
  WORKFLOW_TRANSITION_CONTINUE,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { FakeDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/fake-decision-model.adapter';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';

/**
 * Integration coverage for the full registry -> orchestrator -> coordinator pipeline, exercised
 * with fake/custom `DecisionModelContract` backends (never a real network call). Complements the
 * per-domain unit tests in `cognitive-runtime-turn-coordinator.service.test.ts` by focusing on:
 * legacy-agent backwards compatibility (CR-01), multi-domain authority runs within a single turn
 * (CR-12), and an all-domains-enabled smoke sweep (CR-11).
 */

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
    decisionModelId: null,
    ...overrides,
  } as AgentEntity;
}

type CountingRegistry = {
  registry: unknown;
  resolveCalls: () => number;
  decideCalls: () => number;
};

function createRegistry(adapter: DecisionModelContract, config?: Record<string, unknown>): CountingRegistry {
  let resolveCalls = 0;
  let decideCalls = 0;
  const wrapped: DecisionModelContract = {
    supportsSpeculativeFanOut: () => adapter.supportsSpeculativeFanOut(),
    decide: async (request: DecisionRequest) => {
      decideCalls += 1;
      return adapter.decide(request);
    },
  };
  const registry = {
    resolve: async () => {
      resolveCalls += 1;
      return {
        entity: {
          id: 'dm-1',
          name: 'test-model',
          backendKind: DecisionBackendKind.FAKE,
          externalModelId: 'test-model',
          supportsSpeculativeFanOut: true,
          config,
        },
        adapter: wrapped,
      };
    },
  };
  return { registry, resolveCalls: () => resolveCalls, decideCalls: () => decideCalls };
}

function createCoordinator(registry: unknown, telemetry: DecisionTelemetryService = new DecisionTelemetryService()) {
  const orchestrator = new DecisionOrchestratorService(
    new RuntimeStateBuilderService(),
    new DecisionCandidateBuilderService(),
    registry as never,
    new DecisionTelemetryService(),
    { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never,
  );
  return new CognitiveRuntimeTurnCoordinator(orchestrator, telemetry);
}

/** Answers `tool_routing` (invoke `grep`) and `tool_args_closed` (`directory: 'src'`) correctly against real candidate spaces; everything else is a harmless no-op selection. */
function createToolFixtureAdapter(): DecisionModelContract {
  return {
    supportsSpeculativeFanOut: () => true,
    decide: async (request: DecisionRequest): Promise<DecisionResult> => {
      if (request.domain === DECISION_DOMAIN_TOOL_ROUTING) {
        return {
          domain: request.domain,
          selections: [
            { questionId: 'routing_action', candidateId: ROUTING_ACTION_INVOKE_TOOL, label: 'Invoke a tool' },
            { questionId: 'tool_choice', candidateId: 'tool:grep', label: 'grep' },
          ],
          routingAction: ROUTING_ACTION_INVOKE_TOOL,
          selectedToolName: 'grep',
          confidence: 0.95,
          backend: DecisionBackendKind.FAKE,
          durationMs: 1,
        };
      }
      if (request.domain === DECISION_DOMAIN_TOOL_ARGS_CLOSED) {
        return {
          domain: request.domain,
          selections: [{ questionId: 'arg:directory', candidateId: 'value:src', label: 'src' }],
          closedArgs: { directory: 'src' },
          confidence: 0.95,
          backend: DecisionBackendKind.FAKE,
          durationMs: 1,
        };
      }
      const fallbackQuestion = request.space.questions[0];
      const fallbackOption = fallbackQuestion?.options[0];
      return {
        domain: request.domain,
        selections:
          fallbackQuestion && fallbackOption ? [{ questionId: fallbackQuestion.id, candidateId: fallbackOption.id, label: fallbackOption.label }] : [],
        confidence: 0.95,
        backend: DecisionBackendKind.FAKE,
        durationMs: 1,
      };
    },
  };
}

const toolFixtureTurnInput: Omit<TurnPrepareInput, 'agent'> = {
  availableTools: [{ name: 'grep', description: 'search files' }],
  toolArgumentSchemas: {
    grep: { type: 'object', properties: { directory: { type: 'string', enum: ['src', 'test'] }, query: { type: 'string' } } },
  },
  toolPermissionCount: 1,
};

describe('cognitive-runtime integration: backwards-compat + multi-domain authority (CR-01, CR-02, CR-03, CR-11, CR-28)', () => {
  test('legacy agent (decisionMode = none) triggers zero decision invocations', async () => {
    const fake = new FakeDecisionModelAdapter();
    const { registry, resolveCalls, decideCalls } = createRegistry(fake, { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.95 });
    const coordinator = createCoordinator(registry);

    const result = await coordinator.prepareTurn({
      agent: baseAgent({ decisionMode: DecisionMode.NONE, decisionModelId: null }),
      ...toolFixtureTurnInput,
    });

    expect(result.shadowRecords).toEqual([]);
    expect(result.materializedToolRouting).toBeUndefined();
    expect(resolveCalls()).toBe(0);
    expect(decideCalls()).toBe(0);
  });

  test('legacy agent with no decisionModelId triggers zero decision invocations even if decisionMode is shadow', async () => {
    const fake = new FakeDecisionModelAdapter();
    const { registry, resolveCalls, decideCalls } = createRegistry(fake, { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.95 });
    const coordinator = createCoordinator(registry);

    const result = await coordinator.prepareTurn({
      agent: baseAgent({ decisionMode: DecisionMode.SHADOW, decisionModelId: null }),
      ...toolFixtureTurnInput,
    });

    expect(result.shadowRecords).toEqual([]);
    expect(resolveCalls()).toBe(0);
    expect(decideCalls()).toBe(0);
  });

  test('authority mode materializes tool_routing (D1) and tool_args_closed (D2) end-to-end in a single turn via the coordinator', async () => {
    const adapter = createToolFixtureAdapter();
    const { registry } = createRegistry(adapter);
    const coordinator = createCoordinator(registry);

    const result = await coordinator.prepareTurn({
      agent: baseAgent({
        decisionMode: DecisionMode.AUTHORITY,
        decisionModelId: 'dm-1' as never,
        decisionPolicy: { enabledDomains: ['tool_routing', 'tool_args_closed'], thresholds: { default: 0.5 } },
      }),
      ...toolFixtureTurnInput,
    });

    expect(result.materializedToolRouting?.toolName).toBe('grep');
    expect(result.materializedToolRouting?.skipLlmToolSelection).toBe(true);
    expect(result.prefilledToolArgs).toEqual({ directory: 'src' });
    expect(result.shadowRecords.map((record) => record.domain).sort()).toEqual([DECISION_DOMAIN_TOOL_ARGS_CLOSED, DECISION_DOMAIN_TOOL_ROUTING].sort());
  });

  test('authority mode materializes an allowed workflow_transition (D6) alongside tool routing (D1) in the same turn', async () => {
    const adapter: DecisionModelContract = {
      supportsSpeculativeFanOut: () => true,
      decide: async (request: DecisionRequest): Promise<DecisionResult> => {
        if (request.domain === DECISION_DOMAIN_TOOL_ROUTING) {
          return {
            domain: request.domain,
            selections: [
              { questionId: 'routing_action', candidateId: ROUTING_ACTION_INVOKE_TOOL, label: 'Invoke a tool' },
              { questionId: 'tool_choice', candidateId: 'tool:grep', label: 'grep' },
            ],
            routingAction: ROUTING_ACTION_INVOKE_TOOL,
            selectedToolName: 'grep',
            confidence: 0.9,
            backend: DecisionBackendKind.FAKE,
            durationMs: 1,
          };
        }
        if (request.domain === DECISION_DOMAIN_WORKFLOW_TRANSITION) {
          return {
            domain: request.domain,
            selections: [{ questionId: 'workflow_transition', candidateId: 'step:step-2', label: 'Continue' }],
            workflowTransition: { kind: WORKFLOW_TRANSITION_CONTINUE, targetStepId: 'step-2' },
            confidence: 0.9,
            backend: DecisionBackendKind.FAKE,
            durationMs: 1,
          };
        }
        return { domain: request.domain, selections: [], confidence: 0.9, backend: DecisionBackendKind.FAKE, durationMs: 1 };
      },
    };
    const { registry } = createRegistry(adapter);
    const coordinator = createCoordinator(registry);

    const result = await coordinator.prepareTurn({
      agent: baseAgent({
        decisionMode: DecisionMode.AUTHORITY,
        decisionModelId: 'dm-1' as never,
        decisionPolicy: { enabledDomains: ['tool_routing', 'workflow_transition'], thresholds: { default: 0.5 } },
      }),
      ...toolFixtureTurnInput,
      workflowTransitions: [{ kind: WORKFLOW_TRANSITION_CONTINUE, targetStepId: 'step-2', label: 'Continue with next step' }],
    });

    expect(result.materializedToolRouting?.toolName).toBe('grep');
    expect(result.materializedWorkflowTransition).toEqual({ kind: WORKFLOW_TRANSITION_CONTINUE, targetStepId: 'step-2' });
  });

  test('all six decision domains enabled: fake backend smoke run records a selection for every domain', async () => {
    const fake = new FakeDecisionModelAdapter();
    const { registry } = createRegistry(fake, { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.95 });
    const coordinator = createCoordinator(registry);

    const result = await coordinator.prepareTurn({
      agent: baseAgent({
        decisionMode: DecisionMode.SHADOW,
        decisionModelId: 'dm-1' as never,
        // No `enabledDomains` => orchestrator.isDomainEnabled() treats every domain as enabled.
        decisionPolicy: {},
      }),
      ...toolFixtureTurnInput,
      knowledgeCandidates: [{ chunkId: 'chunk-1' as never, score: 0.9, sourceTitle: 'Doc A' }],
      workflowTransitions: [{ kind: WORKFLOW_TRANSITION_CONTINUE, targetStepId: 'step-2', label: 'Continue' }],
    });

    const recordedDomains = new Set(result.shadowRecords.map((record) => record.domain));
    expect(recordedDomains.size).toBe(DECISION_DOMAINS.length);
    for (const domain of DECISION_DOMAINS) {
      expect(recordedDomains.has(domain)).toBe(true);
    }
    for (const record of result.shadowRecords) {
      expect(record.result.selections.length).toBeGreaterThan(0);
    }
    // Shadow mode never materializes, regardless of how many domains ran.
    expect(result.materializedToolRouting).toBeUndefined();
    expect(result.prefilledToolArgs).toBeUndefined();
    expect(result.materializedWorkflowTransition).toBeUndefined();
  });

  test('authority mode falls back to System 2 (no materialization) when confidence is below the configured per-agent threshold', async () => {
    const fake = new FakeDecisionModelAdapter();
    const { registry } = createRegistry(fake, { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.1 });
    const coordinator = createCoordinator(registry);

    const result = await coordinator.prepareTurn({
      agent: baseAgent({
        decisionMode: DecisionMode.AUTHORITY,
        decisionModelId: 'dm-1' as never,
        decisionPolicy: { enabledDomains: ['tool_routing'], thresholds: { default: 0.99 } },
      }),
      ...toolFixtureTurnInput,
    });

    expect(result.materializedToolRouting).toBeUndefined();
    expect(result.shadowRecords).toHaveLength(1);
    expect(result.shadowRecords[0]?.result.confidence).toBe(0.1);
  });

  test('shadow mode records selections for multiple domains without materializing, and finalizeShadow reports tool-routing divergence', async () => {
    const adapter = createToolFixtureAdapter();
    const { registry } = createRegistry(adapter);
    const divergences: Array<{ match: boolean }> = [];
    const telemetry = {
      recordShadowDivergence: async ({ divergence }: { divergence: { match: boolean } }) => {
        divergences.push({ match: divergence.match });
      },
    } as unknown as DecisionTelemetryService;
    const coordinator = createCoordinator(registry, telemetry);

    const agent = baseAgent({
      decisionMode: DecisionMode.SHADOW,
      decisionModelId: 'dm-1' as never,
      decisionPolicy: { enabledDomains: ['tool_routing', 'tool_args_closed'] },
    });

    const prepared = await coordinator.prepareTurn({ agent, ...toolFixtureTurnInput });

    expect(prepared.shadowRecords.map((record) => record.domain).sort()).toEqual([DECISION_DOMAIN_TOOL_ARGS_CLOSED, DECISION_DOMAIN_TOOL_ROUTING].sort());
    expect(prepared.materializedToolRouting).toBeUndefined();
    expect(prepared.prefilledToolArgs).toBeUndefined();

    await coordinator.finalizeShadow({ agent, shadowRecords: prepared.shadowRecords, actualToolName: 'grep' });
    await coordinator.finalizeShadow({ agent, shadowRecords: prepared.shadowRecords, actualToolName: 'read_file' });

    expect(divergences).toEqual([{ match: true }, { match: false }]);
  });

  test('legacy agent observable result shape is unchanged (no shadow records, no materialization) even with a decisionPolicy attached', async () => {
    const fake = new FakeDecisionModelAdapter();
    const { registry, decideCalls } = createRegistry(fake, { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'grep', confidence: 0.95 });
    const coordinator = createCoordinator(registry);

    const result = await coordinator.prepareTurn({
      agent: baseAgent({
        decisionMode: DecisionMode.NONE,
        decisionModelId: null,
        decisionPolicy: { enabledDomains: ['tool_routing', 'tool_args_closed'], thresholds: { default: 0 } },
      }),
      ...toolFixtureTurnInput,
    });

    expect(result).toEqual({ shadowRecords: [] });
    expect(decideCalls()).toBe(0);
  });
});
