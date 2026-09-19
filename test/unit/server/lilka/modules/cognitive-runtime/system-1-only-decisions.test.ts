import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import {
  CognitiveRuntimeTurnCoordinator,
  type TurnPrepareInput,
} from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import type { DecisionModelContract } from '@/server/lilka/cognitive-runtime/domain/contracts/decision-model.contract';
import { ArgumentClassificationService } from '@/server/lilka/cognitive-runtime/domain/services/argument-classification.service';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import {
  DECISION_DOMAINS,
  type DecisionRequest,
  type DecisionResult,
  ROUTING_ACTION_UNSUPPORTED,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

const agent = () =>
  ({
    id: 'agent-closed',
    decisionModelId: 'decision-closed',
    decisionMode: DecisionMode.AUTHORITY,
    executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY,
    toolUseMode: 'direct',
  }) as AgentEntity;
const input = (): TurnPrepareInput => ({
  agent: agent(),
  goal: 'Apply the known configuration',
  availableTools: [{ name: 'configure', description: 'Apply the known configuration' }],
  toolArgumentSchemas: { configure: { type: 'object', properties: {}, required: [] } },
  toolPermissionCount: 1,
  constraints: { allowSystem2: false, allowCompletion: false },
});
function select(request: DecisionRequest, choices: Record<string, string> = {}): DecisionResult {
  return {
    domain: request.domain,
    backend: DecisionBackendKind.FAKE,
    durationMs: 1,
    confidence: 0.95,
    selections: request.space.questions.map((question) => {
      const candidate = question.options.find((option) => option.id === choices[question.id]) ?? question.options[0]!;
      return { questionId: question.id, candidateId: candidate.id, label: candidate.label };
    }),
  };
}
function fixture(decide: DecisionModelContract['decide'] = async (request) => select(request), fanOut = true) {
  const requests: DecisionRequest[] = [];
  const fallbacks: unknown[] = [];
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const telemetry = new DecisionTelemetryService({
    appendExecutionEvent: async (_traceId: string, event: { type: string; payload: Record<string, unknown> }) => {
      events.push(event);
    },
  } as never);
  telemetry.recordFallbackSystem2 = async (event) => {
    fallbacks.push(event);
  };
  const registry = {
    resolve: async () => ({
      entity: { id: 'decision-closed', backendKind: DecisionBackendKind.FAKE, supportsSpeculativeFanOut: fanOut },
      adapter: {
        supportsSpeculativeFanOut: () => fanOut,
        decide: async (request: DecisionRequest) => {
          requests.push(request);
          return decide(request);
        },
      },
    }),
  };
  const orchestrator = new DecisionOrchestratorService(new RuntimeStateBuilderService(), new DecisionCandidateBuilderService(), registry as never, telemetry, {
    warn: () => {},
  } as never);
  return { coordinator: new CognitiveRuntimeTurnCoordinator(orchestrator, telemetry), orchestrator, registry, requests, fallbacks, events };
}

describe('System 1 Only closed decision space', () => {
  test.each(DECISION_DOMAINS)('%s never exposes System 2, including runtime workflow escalation', (domain) => {
    const state = new RuntimeStateBuilderService().build({
      ...input(),
      workflowTransitions: [{ kind: 'SYSTEM_2', targetStepId: 'open', label: 'Open planning' }],
    });
    const space = new DecisionCandidateBuilderService().build(domain, state, { selectedToolName: 'configure' });
    expect(space.questions.flatMap((question) => question.options).some((option) => option.id === 'SYSTEM_2' || option.metadata?.kind === 'SYSTEM_2')).toBe(
      false,
    );
    expect(space.questions.flatMap((question) => question.options).some((option) => option.id === ROUTING_ACTION_UNSUPPORTED)).toBe(true);
  });

  test('empty action space offers explicit unsupported and only offers completion after progress', () => {
    const builder = new DecisionCandidateBuilderService();
    const state = new RuntimeStateBuilderService().build({ ...input(), availableTools: [] });
    expect(builder.buildToolRoutingSpace(state).questions[0]?.options.map((option) => option.id)).toEqual(['UNSUPPORTED']);
    expect(
      builder
        .buildToolRoutingSpace({ ...state, constraints: { ...state.constraints, allowCompletion: true } })
        .questions[0]?.options.map((option) => option.id),
    ).toEqual(['UNSUPPORTED', 'DONE']);
  });

  test('runtime identifies tools requiring open arguments in the action space', () => {
    const state = new RuntimeStateBuilderService().build({
      ...input(),
      toolArgumentSchemas: { configure: { type: 'object', properties: { code: { type: 'string' }, mode: { enum: ['safe'] } }, required: ['code', 'mode'] } },
    });
    const space = new DecisionCandidateBuilderService().buildToolRoutingSpace(state);
    expect(space.questions.find((question) => question.id === 'tool_choice')?.options[0]?.metadata?.openArgumentNames).toEqual(['code']);
  });

  test('bounded integer candidates respect both inclusive and exclusive limits and multiples', () => {
    const parameters = new ArgumentClassificationService().classifyToolParameters({
      type: 'object',
      properties: { count: { type: 'integer', minimum: 0, exclusiveMinimum: 1, maximum: 9, exclusiveMaximum: 8, multipleOf: 2 } },
    });
    expect(parameters[0]?.values).toEqual([2, 4, 6]);
  });

  test('generation policy participates in state and candidate freshness', () => {
    const stateBuilder = new RuntimeStateBuilderService();
    const candidateBuilder = new DecisionCandidateBuilderService();
    const closed = stateBuilder.build(input());
    const open = stateBuilder.build({
      ...input(),
      agent: { ...agent(), executionStrategy: ExecutionStrategy.SYSTEM_1_FIRST },
      constraints: { allowSystem2: true, allowCompletion: false },
    });
    expect(closed.constraints?.allowSystem2).toBe(false);
    expect(closed.stateVersion).not.toBe(open.stateVersion);
    expect(candidateBuilder.buildToolRoutingSpace(closed).candidateSetVersion).not.toBe(candidateBuilder.buildToolRoutingSpace(open).candidateSetVersion);
  });

  test('null, constants, enum booleans and bounded integers preserve JSON types', () => {
    const schema = {
      type: 'object',
      properties: {
        nullable: { type: 'null' },
        enabled: { type: 'boolean' },
        fixed: { const: null },
        count: { type: 'integer', minimum: 1, maximum: 2 },
        mode: { enum: [false, 'false'] },
      },
    };
    const classified = new ArgumentClassificationService().classifyToolParameters(schema);
    expect(classified.map(({ name, values, enumValues }) => [name, values ?? enumValues])).toEqual([
      ['nullable', [null]],
      ['enabled', [true, false]],
      ['fixed', [null]],
      ['count', [1, 2]],
      ['mode', [false, 'false']],
    ]);
  });
});

describe('System 1 Only coordinator', () => {
  test('the explicit strategy forbids escalation even when callers omit constraints', async () => {
    const { coordinator, requests } = fixture();
    const outcome = await coordinator.prepareTurn({ ...input(), constraints: undefined });
    expect(outcome.materializedToolRouting?.toolName).toBe('configure');
    expect(requests[0]?.state.constraints?.allowSystem2).toBe(false);
    expect(requests[0]?.space.questions.flatMap((question) => question.options).some((option) => option.id === 'SYSTEM_2')).toBe(false);
  });

  test('zero required arguments and optional open fields need only a routing decision', async () => {
    const { coordinator, requests } = fixture();
    const outcome = await coordinator.prepareTurn({
      ...input(),
      toolArgumentSchemas: { configure: { type: 'object', properties: { comment: { type: 'string' } } } },
    });
    expect(outcome.materializedToolRouting).toEqual({ toolName: 'configure', skipLlmToolSelection: true, closedArgs: undefined });
    expect(outcome.prefilledToolArgs ?? {}).toEqual({});
    expect(outcome.unsupportedReason).toBeUndefined();
    expect(requests.map((request) => request.domain)).toEqual(['tool_routing']);
    expect(requests[0]?.state.goal).toBe('Apply the known configuration');
  });

  test.each([true, false])('typed closed arguments materialize with fan-out=%s while optional open fields remain absent', async (fanOut) => {
    const { coordinator, requests } = fixture(async (request) => select(request), fanOut);
    const outcome = await coordinator.prepareTurn({
      ...input(),
      toolArgumentSchemas: {
        configure: {
          type: 'object',
          required: ['nullable', 'enabled', 'count', 'mode'],
          properties: {
            nullable: { type: 'null' },
            enabled: { type: 'boolean' },
            count: { type: 'integer', minimum: 1, maximum: 2 },
            mode: { const: 'safe' },
            comment: { type: 'string' },
          },
        },
      },
    });
    expect(outcome.prefilledToolArgs).toEqual({ nullable: null, enabled: true, count: 1, mode: 'safe' });
    expect(outcome.materializedToolRouting?.toolName).toBe('configure');
    expect(outcome.unsupportedReason).toBeUndefined();
    expect(requests.every((request) => request.state.constraints?.allowSystem2 === false)).toBe(true);
  });

  test('required open argument is explicitly unsupported before materialization', async () => {
    const { coordinator, requests, fallbacks } = fixture();
    const outcome = await coordinator.prepareTurn({
      ...input(),
      toolArgumentSchemas: { configure: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } },
    });
    expect(outcome.routingAction).toBe('UNSUPPORTED');
    expect(outcome.unsupportedReason).toBe('open_arguments');
    expect(outcome.materializedToolRouting).toBeUndefined();
    expect(requests.map((request) => request.domain)).toEqual(['tool_routing']);
    expect(fallbacks).toEqual([]);
  });

  test('explicit unsupported is preserved and does not materialize an argument', async () => {
    const { coordinator, fallbacks } = fixture(async (request) =>
      select(request, request.domain === 'tool_args_closed' ? { 'arg:enabled': 'UNSUPPORTED' } : {}),
    );
    const outcome = await coordinator.prepareTurn({
      ...input(),
      toolArgumentSchemas: { configure: { type: 'object', properties: { enabled: { type: 'boolean' } }, required: ['enabled'] } },
    });
    expect(outcome.unsupportedReason).toBe('unsupported_action');
    expect(outcome.routingAction).toBe('UNSUPPORTED');
    expect(outcome.materializedToolRouting).toBeUndefined();
    expect(outcome.prefilledToolArgs).toBeUndefined();
    expect(fallbacks).toEqual([]);
  });

  test.each([
    'low_confidence',
    'invalid',
    'stale',
    'backend_error',
  ] as const)('%s terminates without fallback or invalid effects even after progress', async (failure) => {
    const { coordinator, fallbacks } = fixture(async (request) => {
      if (failure === 'backend_error') throw new Error('decision backend offline');
      const result = select(request);
      if (failure === 'low_confidence') result.confidence = 0.1;
      if (failure === 'stale') result.stale = true;
      if (failure === 'invalid') result.selections = [{ questionId: 'routing_action', candidateId: 'SYSTEM_2', label: 'forged' }];
      return result;
    });
    const outcome = await coordinator.prepareTurn({
      ...input(),
      constraints: { allowSystem2: false, allowCompletion: true },
      artifacts: [{ kind: 'tool_result', summary: 'Previous effect retained' }],
    });
    expect(outcome.routingAction).toBe('UNSUPPORTED');
    expect(outcome.unsupportedReason).toBe(failure === 'low_confidence' ? 'confidence' : failure === 'backend_error' ? 'decision_invoke_failed' : 'stale');
    expect(outcome.materializedToolRouting).toBeUndefined();
    expect(fallbacks).toEqual([]);
  });

  test('malformed backend payload terminates explicitly without attempting an action', async () => {
    const { coordinator, fallbacks, events } = fixture(async (request) => ({ ...select(request), selections: undefined }) as unknown as DecisionResult);
    const outcome = await coordinator.prepareTurn({ ...input(), traceId: 'closed-trace' });
    expect(outcome.routingAction).toBe('UNSUPPORTED');
    expect(outcome.unsupportedReason).toBe('invalid_decision');
    expect(outcome.materializedToolRouting).toBeUndefined();
    expect(fallbacks).toEqual([]);
    expect(events.find((event) => event.type === 'decision.error')?.payload).toEqual({ code: 'system_1_only_unsupported', message: 'invalid_decision' });
    expect(events.find((event) => event.type === 'decision.completed')?.payload.selections).toEqual([]);
  });

  test('missing authority or decision backend fails closed', async () => {
    const { coordinator, requests } = fixture();
    for (const overrides of [{ decisionMode: DecisionMode.SHADOW }, { decisionModelId: undefined }]) {
      const outcome = await coordinator.prepareTurn({ ...input(), agent: { ...agent(), ...overrides } as AgentEntity });
      expect(outcome.routingAction).toBe('UNSUPPORTED');
      expect(outcome.unsupportedReason).toBe('system_1_unavailable');
      expect(outcome.materializedToolRouting).toBeUndefined();
    }
    expect(requests).toEqual([]);
  });

  test('backend registry missing or throwing cannot become a generative fallback', async () => {
    const { coordinator, registry, fallbacks } = fixture();
    registry.resolve = async () => null as never;
    expect((await coordinator.prepareTurn(input())).unsupportedReason).toBe('decision_model_not_found');
    registry.resolve = async () => {
      throw new Error('registry unavailable');
    };
    expect((await coordinator.prepareTurn(input())).unsupportedReason).toBe('decision_model_resolution_failed');
    expect(fallbacks).toEqual([]);
  });

  test('capability refresh revocation never returns the previously selected tool', async () => {
    const { coordinator, fallbacks } = fixture();
    const outcome = await coordinator.prepareTurn({
      ...input(),
      refreshCapabilities: async () => ({ availableTools: [], toolArgumentSchemas: {}, toolPermissionCount: 0 }),
    });
    expect(outcome.routingAction).toBe('UNSUPPORTED');
    expect(outcome.materializedToolRouting).toBeUndefined();
    expect(outcome.unsupportedReason).toBeDefined();
    expect(fallbacks).toEqual([]);
  });

  test('cancellation rejects before any decision is invoked', async () => {
    const { coordinator, requests } = fixture();
    const controller = new AbortController();
    controller.abort(new Error('execution cancelled'));
    await expect(coordinator.prepareTurn({ ...input(), abortSignal: controller.signal })).rejects.toThrow('execution cancelled');
    expect(requests).toEqual([]);
  });

  test('ignoring optional memory does not materialize a memory operation', async () => {
    const { coordinator } = fixture(async (request) => select(request, { memory_action: 'IGNORE' }));
    const outcome = await coordinator.prepareTurn({ ...input(), memoryCandidates: [{ scope: 'PROJECT', authorized: true }] });
    expect(outcome.materializedMemoryRouting).toBeUndefined();
    expect(outcome.materializedToolRouting?.toolName).toBe('configure');
    expect(outcome.unsupportedReason).toBeUndefined();
  });

  test('completion is a runtime capability and never follows an empty run', async () => {
    const { coordinator } = fixture(async (request) => ({
      ...select(request),
      selections: [{ questionId: 'routing_action', candidateId: 'DONE', label: 'Done' }],
    }));
    const rejected = await coordinator.prepareTurn(input());
    expect(rejected.routingAction).toBe('UNSUPPORTED');
    expect(rejected.materializedToolRouting).toBeUndefined();
    const completed = await coordinator.prepareTurn({ ...input(), constraints: { allowSystem2: false, allowCompletion: true } });
    expect(completed.routingAction).toBe('DONE');
    expect(completed.unsupportedReason).toBeUndefined();
  });

  test('forged typed arguments do not preserve an earlier routing action', async () => {
    const { coordinator } = fixture(async (request) => ({
      ...select(request),
      ...(request.domain === 'tool_args_closed' ? { closedArgs: { enabled: 'invented' } } : {}),
    }));
    const outcome = await coordinator.prepareTurn({
      ...input(),
      toolArgumentSchemas: { configure: { type: 'object', properties: { enabled: { type: 'boolean' } }, required: ['enabled'] } },
    });
    expect(outcome.routingAction).toBe('UNSUPPORTED');
    expect(outcome.unsupportedReason).toBe('invalid_decision');
    expect(outcome.materializedToolRouting).toBeUndefined();
    expect(outcome.prefilledToolArgs).toBeUndefined();
  });

  test('knowledge selection remains available without a generative dependency', async () => {
    const { coordinator } = fixture();
    const outcome = await coordinator.prepareTurn({ ...input(), knowledgeCandidates: [{ chunkId: 'context-known' as never, score: 0.9 }] });
    expect(outcome.gatedKnowledgeChunkIds).toEqual(['context-known']);
    expect(outcome.materializedToolRouting?.toolName).toBe('configure');
    expect(outcome.unsupportedReason).toBeUndefined();
  });
});
