import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionModelRegistryService } from '@/server/lilka/cognitive-runtime/application/services/decision-model-registry.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { DecisionModelContract } from '@/server/lilka/cognitive-runtime/domain/contracts/decision-model.contract';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import {
  type DecisionRequest,
  type DecisionResult,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { FakeDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/fake-decision-model.adapter';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';

class ThrowingDecisionModelAdapter extends DecisionModelContract {
  supportsSpeculativeFanOut(): boolean {
    return true;
  }
  async decide(): Promise<DecisionResult> {
    throw new Error('backend_unreachable');
  }
}

class CountingDecisionModelAdapter extends DecisionModelContract {
  callCount = 0;
  constructor(private readonly delegate: DecisionModelContract) {
    super();
  }
  supportsSpeculativeFanOut(): boolean {
    return this.delegate.supportsSpeculativeFanOut();
  }
  async decide(request: DecisionRequest): Promise<DecisionResult> {
    this.callCount += 1;
    return this.delegate.decide(request);
  }
}

function createTelemetryStub() {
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
  return { events, telemetry };
}

const silentLogger = { warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } as never;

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

  test('qualified backend threshold overrides the generic policy threshold', async () => {
    const adapter = new CountingDecisionModelAdapter(new FakeDecisionModelAdapter());
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'qualified Laya',
          backendKind: DecisionBackendKind.LAYA,
          externalModelId: 'laya-typed-decisions',
          supportsSpeculativeFanOut: true,
          config: {
            routingAction: ROUTING_ACTION_INVOKE_TOOL,
            toolName: 'grep',
            confidence: 0.1,
            authorityQualifiedDomains: ['tool_routing'],
            confidenceThresholds: { tool_routing: 0 },
          },
        },
        adapter,
      }),
    } as unknown as DecisionModelRegistryService;
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      silentLogger,
    );
    const agent = baseAgent({
      decisionMode: DecisionMode.AUTHORITY,
      decisionModelId: 'dm-1' as never,
      decisionPolicy: { thresholds: { default: 0.7 } },
    });
    const state = new RuntimeStateBuilderService().build({
      agent,
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    });

    const outcome = await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });

    expect(outcome?.materialized).toBe(true);
    expect(outcome?.fallbackSystem2).toBe(false);
    expect(adapter.callCount).toBe(1);
  });

  test('unqualified domains cannot gain authority but remain available in shadow mode', async () => {
    const adapter = new CountingDecisionModelAdapter(new FakeDecisionModelAdapter());
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'qualified Laya',
          backendKind: DecisionBackendKind.LAYA,
          externalModelId: 'laya-typed-decisions',
          supportsSpeculativeFanOut: true,
          config: { authorityQualifiedDomains: ['tool_routing'] },
        },
        adapter,
      }),
    } as unknown as DecisionModelRegistryService;
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      silentLogger,
    );
    const authority = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
    const shadow = baseAgent({ decisionMode: DecisionMode.SHADOW, decisionModelId: 'dm-1' as never });
    const closedState = new RuntimeStateBuilderService().build({
      agent: authority,
      availableTools: [],
      toolPermissionCount: 0,
      memoryCandidates: [],
      constraints: { allowSystem2: false },
    });
    const shadowState = new RuntimeStateBuilderService().build({ agent: shadow, availableTools: [], toolPermissionCount: 0, memoryCandidates: [] });

    const rejected = await orchestrator.runDomainCycle({ agent: authority, domain: 'memory_routing', state: closedState });
    expect(adapter.callCount).toBe(0);
    const observed = await orchestrator.runDomainCycle({ agent: shadow, domain: 'memory_routing', state: shadowState });

    expect(rejected?.fallbackSystem2).toBe(false);
    expect(rejected?.unsupportedReason).toBe('domain_unqualified');
    expect(observed?.shadowOnly).toBe(true);
    expect(adapter.callCount).toBeGreaterThan(0);
  });

  test('qualified authority fails closed above the configured candidate head budget', async () => {
    const adapter = new CountingDecisionModelAdapter(new FakeDecisionModelAdapter());
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'qualified Laya',
          backendKind: DecisionBackendKind.LAYA,
          externalModelId: 'laya-typed-decisions',
          supportsSpeculativeFanOut: true,
          config: { authorityQualifiedDomains: ['tool_routing'], maxCandidatesPerQuestion: 20 },
        },
        adapter,
      }),
    } as unknown as DecisionModelRegistryService;
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      silentLogger,
    );
    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
    const state = new RuntimeStateBuilderService().build({
      agent,
      availableTools: Array.from({ length: 21 }, (_, index) => ({ name: `tool_${index}`, description: `Tool ${index}` })),
      toolPermissionCount: 21,
      constraints: { allowSystem2: false },
    });

    const outcome = await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });

    expect(outcome?.unsupportedReason).toBe('candidate_head_budget_exceeded');
    expect(adapter.callCount).toBe(0);
  });

  test('English-only qualification rejects a non-English authority goal before inference', async () => {
    const adapter = new CountingDecisionModelAdapter(new FakeDecisionModelAdapter());
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'qualified Laya',
          backendKind: DecisionBackendKind.LAYA,
          externalModelId: 'laya-typed-decisions',
          supportsSpeculativeFanOut: true,
          config: { authorityQualifiedDomains: ['tool_routing'], authorityQualificationLanguage: 'en' },
        },
        adapter,
      }),
    } as unknown as DecisionModelRegistryService;
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      silentLogger,
    );
    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
    const state = new RuntimeStateBuilderService().build({
      agent,
      goal: 'A tarefa está concluída. Finalize agora.',
      availableTools: [],
      toolPermissionCount: 0,
      constraints: { allowSystem2: false, allowCompletion: true },
    });

    const outcome = await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });

    expect(outcome?.unsupportedReason).toBe('language_unqualified');
    expect(adapter.callCount).toBe(0);
  });

  test.each([
    'Bitte teste die Datei und antworte danach.',
    'Bitte file speichern.',
    'Bitte file tool speichern.',
    'Faça a tarefa agora.',
    'Termine la tarea ahora.',
    'Bonjour, termine le fichier maintenant.',
  ])('English-only qualification fails closed for %s', async (goal) => {
    const adapter = new CountingDecisionModelAdapter(new FakeDecisionModelAdapter());
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'qualified Laya',
          backendKind: DecisionBackendKind.LAYA,
          externalModelId: 'laya-typed-decisions',
          supportsSpeculativeFanOut: true,
          config: { authorityQualifiedDomains: ['tool_routing'], authorityQualificationLanguage: 'en' },
        },
        adapter,
      }),
    } as unknown as DecisionModelRegistryService;
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      silentLogger,
    );
    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
    const state = new RuntimeStateBuilderService().build({
      agent,
      goal,
      availableTools: [],
      toolPermissionCount: 0,
      constraints: { allowSystem2: false, allowCompletion: true },
    });

    expect((await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state }))?.unsupportedReason).toBe('language_unqualified');
    expect(adapter.callCount).toBe(0);
  });

  test.each(['Use the file tool, please!', 'Check the task status 🌊'])('English-only qualification accepts English punctuation: %s', async (goal) => {
    const adapter = new CountingDecisionModelAdapter(new FakeDecisionModelAdapter());
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'qualified Laya',
          backendKind: DecisionBackendKind.LAYA,
          externalModelId: 'laya-typed-decisions',
          supportsSpeculativeFanOut: true,
          config: { authorityQualifiedDomains: ['tool_routing'], authorityQualificationLanguage: 'en' },
        },
        adapter,
      }),
    } as unknown as DecisionModelRegistryService;
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      new DecisionTelemetryService(),
      silentLogger,
    );
    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
    const state = new RuntimeStateBuilderService().build({
      agent,
      goal,
      availableTools: [],
      toolPermissionCount: 0,
      constraints: { allowSystem2: false, allowCompletion: true },
    });

    await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });
    expect(adapter.callCount).toBeGreaterThan(0);
  });

  test('runDomainCycle makes zero calls when decisionMode is none', async () => {
    let resolveCalls = 0;
    const registry = {
      resolve: async () => {
        resolveCalls += 1;
        return null;
      },
    } as unknown as DecisionModelRegistryService;
    const { telemetry, events } = createTelemetryStub();
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      telemetry,
      silentLogger,
    );

    const state = new RuntimeStateBuilderService().build({
      agent: baseAgent(),
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    });

    const outcome = await orchestrator.runDomainCycle({ agent: baseAgent(), domain: 'tool_routing', state });

    expect(outcome).toBeNull();
    expect(resolveCalls).toBe(0);
    expect(events).toEqual([]);
  });

  test('runDomainCycle returns null and records error when decision model is not found', async () => {
    const registry = { resolve: async () => null } as unknown as DecisionModelRegistryService;
    const { telemetry, events } = createTelemetryStub();
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      telemetry,
      silentLogger,
    );

    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'missing-dm' as never });
    const state = new RuntimeStateBuilderService().build({ agent, availableTools: [{ name: 'grep', description: 'search' }], toolPermissionCount: 1 });

    const outcome = await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });

    expect(outcome).toBeNull();
    expect(events).toEqual(['error']);
  });

  test('runDomainCycle backend error is non-fatal and triggers fallback', async () => {
    const registry = {
      resolve: async () => ({
        entity: { id: 'dm-1', name: 'throws', backendKind: DecisionBackendKind.FAKE, externalModelId: 'x', supportsSpeculativeFanOut: true, config: {} },
        adapter: new ThrowingDecisionModelAdapter(),
      }),
    } as unknown as DecisionModelRegistryService;
    const { telemetry, events } = createTelemetryStub();
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      telemetry,
      silentLogger,
    );

    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
    const state = new RuntimeStateBuilderService().build({ agent, availableTools: [{ name: 'grep', description: 'search' }], toolPermissionCount: 1 });

    const outcome = await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });

    expect(outcome?.fallbackSystem2).toBe(true);
    expect(outcome?.materialized).toBe(false);
    expect(events).toEqual(['requested', 'error']);
  });

  test('runDomainCycle authority mode materializes and records decision.authority.materialized', async () => {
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
    } as unknown as DecisionModelRegistryService;
    const { telemetry, events } = createTelemetryStub();
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      telemetry,
      silentLogger,
    );

    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never, decisionPolicy: { thresholds: { default: 0.5 } } });
    const state = new RuntimeStateBuilderService().build({ agent, availableTools: [{ name: 'grep', description: 'search' }], toolPermissionCount: 1 });

    const outcome = await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });

    expect(outcome?.fallbackSystem2).toBe(false);
    expect(outcome?.materialized).toBe(true);
    expect(outcome?.result?.selectedToolName).toBe('grep');
    expect(events).toEqual(['requested', 'completed', 'materialized']);
  });

  test('runDomainCycle shadow mode never materializes even with high confidence', async () => {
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
    } as unknown as DecisionModelRegistryService;
    const { telemetry, events } = createTelemetryStub();
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      telemetry,
      silentLogger,
    );

    const agent = baseAgent({ decisionMode: DecisionMode.SHADOW, decisionModelId: 'dm-1' as never });
    const state = new RuntimeStateBuilderService().build({ agent, availableTools: [{ name: 'grep', description: 'search' }], toolPermissionCount: 1 });

    const outcome = await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });

    expect(outcome?.shadowOnly).toBe(true);
    expect(outcome?.materialized).toBe(false);
    expect(events).toEqual(['requested', 'completed', 'skipped']);
  });

  test('runDomainCycle selecting SYSTEM_2 falls back without materializing', async () => {
    const fake = new FakeDecisionModelAdapter();
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'fake',
          backendKind: DecisionBackendKind.FAKE,
          externalModelId: 'fake-deterministic',
          supportsSpeculativeFanOut: true,
          config: { routingAction: ROUTING_ACTION_SYSTEM_2, confidence: 0.95 },
        },
        adapter: fake,
      }),
    } as unknown as DecisionModelRegistryService;
    const { telemetry } = createTelemetryStub();
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      telemetry,
      silentLogger,
    );

    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
    const state = new RuntimeStateBuilderService().build({ agent, availableTools: [{ name: 'grep', description: 'search' }], toolPermissionCount: 1 });

    const outcome = await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });

    expect(outcome?.fallbackSystem2).toBe(true);
    expect(outcome?.materialized).toBe(false);
  });

  test('runDomainCycle retries on stale drift then falls back with trigger=stale', async () => {
    const fake = new FakeDecisionModelAdapter();
    const counting = new CountingDecisionModelAdapter(fake);
    const registry = {
      resolve: async () => ({
        entity: {
          id: 'dm-1',
          name: 'fake',
          backendKind: DecisionBackendKind.FAKE,
          externalModelId: 'fake-deterministic',
          supportsSpeculativeFanOut: true,
          // Tool selected by the model is not among availableTools -> candidate not in space -> stale.
          config: { routingAction: ROUTING_ACTION_INVOKE_TOOL, toolName: 'phantom_tool', confidence: 0.95 },
        },
        adapter: counting,
      }),
    } as unknown as DecisionModelRegistryService;
    const { telemetry, events } = createTelemetryStub();
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      registry,
      telemetry,
      silentLogger,
    );

    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never, decisionPolicy: { maxStaleRetries: 2 } });
    const state = new RuntimeStateBuilderService().build({ agent, availableTools: [{ name: 'grep', description: 'search' }], toolPermissionCount: 1 });

    const outcome = await orchestrator.runDomainCycle({ agent, domain: 'tool_routing', state });

    expect(counting.callCount).toBe(3); // attempt 0,1,2 (maxStaleRetries=2)
    expect(events.filter((event) => event === 'stale')).toHaveLength(3);
    expect(outcome?.result?.stale).toBe(true);
    expect(outcome?.fallbackSystem2).toBe(true);
    expect(outcome?.materialized).toBe(false);
    expect(events).toContain('fallback');
  });

  test('resolveThreshold prefers domain-specific threshold over default', () => {
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      {} as DecisionModelRegistryService,
      new DecisionTelemetryService(),
      silentLogger,
    );

    const agent = baseAgent({ decisionPolicy: { thresholds: { default: 0.5, tool_routing: 0.9 } } });
    expect(orchestrator.resolveThreshold(agent, 'tool_routing')).toBe(0.9);
    expect(orchestrator.resolveThreshold(agent, 'memory_routing')).toBe(0.5);
    expect(orchestrator.resolveThreshold(baseAgent(), 'tool_routing')).toBe(0.7);
  });

  test('orderedDomains filters by decisionPolicy.enabledDomains while preserving fixed order', () => {
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      {} as DecisionModelRegistryService,
      new DecisionTelemetryService(),
      silentLogger,
    );

    const allEnabled = orchestrator.orderedDomains(baseAgent());
    expect(allEnabled).toEqual(['knowledge_gate', 'memory_routing', 'workflow_transition', 'tool_routing', 'tool_args_closed', 'subagent_routing']);

    const restricted = orchestrator.orderedDomains(baseAgent({ decisionPolicy: { enabledDomains: ['tool_routing', 'memory_routing'] } }));
    expect(restricted).toEqual(['memory_routing', 'tool_routing']);
  });

  test('runShadowDecision returns null for authority-mode agents (shadow-only API)', async () => {
    const orchestrator = new DecisionOrchestratorService(
      new RuntimeStateBuilderService(),
      new DecisionCandidateBuilderService(),
      {} as DecisionModelRegistryService,
      new DecisionTelemetryService(),
      silentLogger,
    );

    const shadow = await orchestrator.runShadowDecision({
      agent: baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never }),
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    });

    expect(shadow).toBeNull();
  });
});
