import { describe, expect, it } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import type { DecisionRequest, DecisionResult } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';

const controller = {
  kind: 'decision',
  id: '00000000-0000-4000-8000-000000000001',
} as const;
const selector = {
  kind: 'model',
  id: '00000000-0000-4000-8000-000000000002',
} as const;
const fallback = {
  kind: 'decision',
  id: '00000000-0000-4000-8000-000000000003',
} as const;
const routes = {
  loop: { engines: [controller] },
  tool_selection: { engines: [selector] },
};
const policy = (overrides: object = {}) =>
  CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    routes,
    ...overrides,
  });
const agent = (overrides: object = {}) =>
  ({
    id: 'agent',
    toolUseMode: 'direct',
    cognitivePolicy: policy(),
    ...overrides,
  }) as AgentEntity;
const input = () => ({
  agent: agent(),
  goal: 'Read the current state',
  toolPermissionCount: 1,
  availableTools: [{ name: 'read', description: 'Read state' }],
  toolArgumentSchemas: { read: { type: 'object', properties: {} } },
  constraints: { allowCompletion: false },
});

function selected(request: DecisionRequest, confidence?: number): DecisionResult {
  return {
    domain: request.domain,
    backend: 'test',
    durationMs: 0,
    confidence,
    selections: request.space.questions.map((question) => ({
      questionId: question.id,
      candidateId: question.options[0].id,
      label: question.options[0].label,
    })),
  };
}

function harness(run: (id: string, request: DecisionRequest) => Promise<DecisionResult> = async (_id, request) => selected(request)) {
  const calls: Array<{ id: string; request: DecisionRequest }> = [];
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const telemetry = new DecisionTelemetryService({
    appendExecutionEvent: async (_id: string, event: (typeof events)[number]) => {
      events.push(event);
    },
  } as never);
  const registry = {
    resolveEngine: async (ref: { kind: string; id: string }) => ({
      ref,
      name: ref.kind === 'model' ? 'Selection model' : 'Closed controller',
      backend: ref.kind,
      supportsSpeculativeFanOut: false,
      capabilities: ref.kind === 'model' ? ['selection', 'structured_output'] : ['selection', 'structured_output', 'confidence'],
      adapter: {
        supportsSpeculativeFanOut: () => false,
        decide: async (request: DecisionRequest) => {
          calls.push({ id: ref.id, request });
          return run(ref.id, request);
        },
      },
    }),
  };
  const orchestrator = new DecisionOrchestratorService(new RuntimeStateBuilderService(), new DecisionCandidateBuilderService(), registry as never, telemetry, {
    warn() {},
  } as never);
  return {
    calls,
    events,
    orchestrator,
    coordinator: new CognitiveRuntimeTurnCoordinator(orchestrator, telemetry),
  };
}

describe('explicit policy routes in the existing orchestrator (CRU-03/07/11/12/13/15)', () => {
  it('uses distinct loop and tool selection engines with no legacy backend configuration', async () => {
    const h = harness();
    const result = await h.coordinator.prepareTurn({
      ...input(),
      traceId: 'trace',
    });
    expect(h.calls.map((call) => [call.id, call.request.space.questions.map((question) => question.id)])).toEqual([
      [controller.id, ['routing_action']],
      [selector.id, ['tool_choice']],
    ]);
    expect(result.routingAction).toBe('INVOKE_TOOL');
    expect(result.materializedToolRouting?.toolName).toBe('read');
    expect(
      h.events
        .filter((event) => event.type === 'cognitive.operation')
        .map((event) => event.payload)
        .filter((payload) => payload.outcome === 'completed'),
    ).toEqual([
      expect.objectContaining({
        operation: 'loop',
        engine: controller,
        engineName: 'Closed controller',
        source: 'explicit',
        outcome: 'completed',
      }),
      expect.objectContaining({
        operation: 'tool_selection',
        engine: selector,
        engineName: 'Selection model',
        source: 'explicit',
        outcome: 'completed',
      }),
    ]);
  });

  it('preserves missing confidence through sequential model selections unless a threshold was requested', async () => {
    const h = harness();
    const result = await h.coordinator.prepareTurn(input());
    expect(result.shadowRecords[0]?.result.confidence).toBeUndefined();
    expect(result.materializedToolRouting?.toolName).toBe('read');
    const threshold = agent({
      cognitivePolicy: policy({
        routes: {
          ...routes,
          tool_selection: { engines: [selector], minConfidence: 0 },
        },
      }),
    });
    await expect(h.coordinator.prepareTurn({ ...input(), agent: threshold })).rejects.toMatchObject({
      code: 'COGNITIVE_OPERATION_UNSUPPORTED',
      operation: 'tool_selection',
      reason: 'confidence_unsupported',
    });
  });

  it('executes configured fallback only for an allowed trigger and records both engines', async () => {
    const h = harness(async (id, request) => {
      if (id === controller.id) throw new Error('engine unavailable');
      return selected(request);
    });
    const configured = agent({
      cognitivePolicy: policy({
        routes: {
          ...routes,
          loop: { engines: [controller, fallback], fallbackOn: ['error'] },
        },
      }),
    });
    const result = await h.coordinator.prepareTurn({
      ...input(),
      agent: configured,
      traceId: 'trace',
    });
    expect(result.materializedToolRouting?.toolName).toBe('read');
    expect(h.calls.map((call) => call.id)).toEqual([controller.id, fallback.id, selector.id]);
    expect(h.events).toContainEqual(
      expect.objectContaining({
        type: 'cognitive.operation',
        payload: expect.objectContaining({
          operation: 'loop',
          engine: controller,
          destination: fallback,
          outcome: 'fallback',
          reason: 'error',
        }),
      }),
    );
  });

  it('does not fall through to another engine or generation route without matching fallback authorization', async () => {
    const h = harness(async () => {
      throw new Error('unavailable');
    });
    const configured = agent({
      cognitivePolicy: policy({
        routes: {
          ...routes,
          loop: { engines: [controller, fallback], fallbackOn: ['timeout'] },
          generation: { engines: [selector] },
        },
      }),
    });
    await expect(h.coordinator.prepareTurn({ ...input(), agent: configured })).rejects.toMatchObject({
      code: 'COGNITIVE_OPERATION_UNSUPPORTED',
      operation: 'loop',
      reason: 'error',
    });
    expect(h.calls.map((call) => call.id)).toEqual([controller.id]);
  });

  it('escalates exhaustion only through an explicit target and trigger', async () => {
    const h = harness(async () => {
      throw new Error('unavailable');
    });
    const configured = agent({
      cognitivePolicy: policy({
        routes: {
          ...routes,
          loop: {
            engines: [controller],
            fallbackOn: ['error'],
            escalateTo: 'generation',
          },
          generation: { engines: [selector] },
        },
      }),
    });
    const result = await h.coordinator.prepareTurn({
      ...input(),
      agent: configured,
      traceId: 'trace',
    });
    expect(result.escalationOperation).toBe('generation');
    expect(result.materializedToolRouting).toBeUndefined();
    expect(h.calls.map((call) => call.id)).toEqual([controller.id]);
  });

  it('rejects a denied fallback before it can be invoked', async () => {
    const h = harness(async () => {
      throw new Error('unavailable');
    });
    const configured = policy({
      routes: {
        ...routes,
        loop: { engines: [controller, fallback], fallbackOn: ['error'] },
      },
    });
    configured.deniedEngines = [configured.routes.loop!.engines[1]];
    await expect(
      h.coordinator.prepareTurn({
        ...input(),
        agent: agent({ cognitivePolicy: configured }),
      }),
    ).rejects.toMatchObject({
      code: 'COGNITIVE_OPERATION_UNSUPPORTED',
      operation: 'loop',
      reason: 'engine_denied',
    });
    expect(h.calls.map((call) => call.id)).not.toContain(fallback.id);
  });

  it('requires tool_selection after the controller chooses a tool and never borrows the loop engine', async () => {
    const h = harness();
    await expect(
      h.coordinator.prepareTurn({
        ...input(),
        agent: agent({
          cognitivePolicy: policy({ routes: { loop: routes.loop } }),
        }),
      }),
    ).rejects.toMatchObject({
      code: 'COGNITIVE_OPERATION_UNSUPPORTED',
      operation: 'tool_selection',
      reason: 'route_missing',
    });
    expect(h.calls.map((call) => call.id)).toEqual([controller.id]);
  });

  it('rejects stale candidates and never returns the selected action', async () => {
    const h = harness();
    await expect(
      h.coordinator.prepareTurn({
        ...input(),
        refreshCapabilities: async () => ({
          availableTools: [],
          toolArgumentSchemas: {},
          toolPermissionCount: 0,
        }),
      }),
    ).rejects.toMatchObject({
      code: 'COGNITIVE_OPERATION_UNSUPPORTED',
      operation: 'loop',
      reason: 'stale',
    });
    expect(h.calls.map((call) => call.id)).toEqual([controller.id]);
  });

  it('bounds configured retries and never converts invalid candidate IDs into an action', async () => {
    const h = harness(async (_id, request) => ({
      ...selected(request),
      selections: [
        {
          questionId: 'routing_action',
          candidateId: 'forged',
          label: 'forged',
        },
      ],
    }));
    const configured = agent({
      cognitivePolicy: policy({
        routes: {
          ...routes,
          loop: {
            engines: [controller],
            fallbackOn: ['invalid_decision'],
            maxRetries: 1,
          },
        },
      }),
    });
    await expect(h.coordinator.prepareTurn({ ...input(), agent: configured })).rejects.toMatchObject({ reason: 'invalid_decision' });
    expect(h.calls.map((call) => call.id)).toEqual([controller.id, controller.id]);
  });

  it('rebuilds a stale candidate snapshot for a permitted retry before materializing', async () => {
    const h = harness();
    const configured = agent({
      cognitivePolicy: policy({
        routes: {
          ...routes,
          loop: { engines: [controller], fallbackOn: ['stale'], maxRetries: 1 },
        },
      }),
    });
    const result = await h.coordinator.prepareTurn({
      ...input(),
      agent: configured,
      refreshCapabilities: async () => ({
        availableTools: [{ name: 'read_fresh', description: 'Current authorized reader' }],
        toolArgumentSchemas: { read_fresh: { type: 'object', properties: {} } },
        toolPermissionCount: 1,
      }),
    });
    expect(result.materializedToolRouting?.toolName).toBe('read_fresh');
    expect(h.calls.map((call) => call.id)).toEqual([controller.id, controller.id, selector.id]);
    expect(h.calls[1].request.state.stateVersion).not.toBe(h.calls[0].request.state.stateVersion);
  });

  it('uses configured confidence fallback and retains the accepted confidence', async () => {
    const h = harness(async (id, request) => selected(request, id === controller.id ? 0.1 : 0.95));
    const configured = agent({
      cognitivePolicy: policy({
        routes: {
          ...routes,
          loop: {
            engines: [controller, fallback],
            fallbackOn: ['low_confidence'],
            minConfidence: 0.7,
          },
        },
      }),
    });
    const result = await h.coordinator.prepareTurn({
      ...input(),
      agent: configured,
    });
    expect(result.shadowRecords[0].result.confidence).toBe(0.95);
    expect(result.materializedToolRouting?.toolName).toBe('read');
    expect(h.calls.map((call) => call.id)).toEqual([controller.id, fallback.id, selector.id]);
  });

  it('runs a generative controller coprocessor through tool_selection without invoking the loop route', async () => {
    const h = harness();
    const configured = agent({
      cognitivePolicy: policy({
        controller: 'generative',
        routes: {
          loop: { engines: [selector] },
          tool_selection: { engines: [controller] },
          generation: { engines: [selector] },
        },
      }),
    });
    const result = await h.coordinator.prepareTurn({
      ...input(),
      agent: configured,
    });
    expect(result.materializedToolRouting?.toolName).toBe('read');
    expect(h.calls.map((call) => call.id)).toEqual([controller.id, controller.id]);
  });

  it('terminates cancellation before fallback even if the adapter ignores abort', async () => {
    const abort = new AbortController();
    const h = harness(async () => {
      abort.abort(new Error('user cancelled'));
      return new Promise(() => {});
    });
    const configured = agent({
      cognitivePolicy: policy({
        routes: {
          ...routes,
          loop: {
            engines: [controller, fallback],
            fallbackOn: ['error', 'timeout'],
          },
        },
      }),
    });
    await expect(
      h.coordinator.prepareTurn({
        ...input(),
        agent: configured,
        abortSignal: abort.signal,
      }),
    ).rejects.toThrow('user cancelled');
    expect(h.calls.map((call) => call.id)).toEqual([controller.id]);
  });

  it('aborts timed-out inference and respects the timeout fallback trigger', async () => {
    let observedAbort = false;
    const h = harness(async (id, request) => {
      if (id !== controller.id) return selected(request);
      request.abortSignal?.addEventListener('abort', () => {
        observedAbort = true;
      });
      return new Promise(() => {});
    });
    const configured = agent({
      cognitivePolicy: policy({
        routes: {
          ...routes,
          loop: {
            engines: [controller, fallback],
            timeoutMs: 100,
            fallbackOn: ['timeout'],
          },
        },
      }),
    });
    const result = await h.coordinator.prepareTurn({
      ...input(),
      agent: configured,
    });
    expect(observedAbort).toBe(true);
    expect(result.materializedToolRouting?.toolName).toBe('read');
    expect(h.calls.map((call) => call.id)).toEqual([controller.id, fallback.id, selector.id]);
  });

  it('projects unrelated memory and conversation out of tool decisions while retaining provenance', async () => {
    const h = harness();
    await h.coordinator.prepareTurn({
      ...input(),
      memoryCandidates: [{ scope: 'USER', authorized: true }],
      artifacts: [
        { kind: 'system', summary: 'private unrelated instructions' },
        { kind: 'tool', summary: 'read completed' },
      ],
    });
    expect(h.calls[0].request.state.memoryCandidates).toBeUndefined();
    expect(h.calls[0].request.state.artifacts).toEqual([{ kind: 'tool', summary: 'read completed' }]);
    expect(h.calls[0].request.state.stateVersion).toMatch(/^[a-f0-9]{16}$/);
  });
});

describe('explicit SYSTEM_2 action obeys cross-operation policy', () => {
  const system2 = async (_id: string, request: DecisionRequest): Promise<DecisionResult> => ({
    ...selected(request),
    selections: [{ questionId: 'routing_action', candidateId: 'SYSTEM_2' }],
  });
  it('does not use an unrelated generation route when loop escalation is absent', async () => {
    const h = harness(system2);
    const configured = agent({ cognitivePolicy: policy({ routes: { ...routes, generation: { engines: [selector] } } }) });
    await expect(h.coordinator.prepareTurn({ ...input(), agent: configured })).rejects.toMatchObject({ operation: 'loop', reason: 'unsupported' });
    expect(h.calls.map((call) => call.id)).toEqual([controller.id]);
  });
  it('routes a declared unsupported escalation to coding without requiring generation', async () => {
    const h = harness(system2);
    const configured = agent({
      cognitivePolicy: policy({
        routes: { ...routes, loop: { engines: [controller], fallbackOn: ['unsupported'], escalateTo: 'coding' }, coding: { engines: [selector] } },
      }),
    });
    const outcome = await h.coordinator.prepareTurn({ ...input(), agent: configured });
    expect(outcome.escalationOperation).toBe('coding');
    expect(outcome.materializedToolRouting).toBeUndefined();
    expect(h.calls.map((call) => call.id)).toEqual([controller.id]);
  });
});

describe('CRU-24 workflow decisions occur only when the selected action hands off', () => {
  const configured = agent({
    cognitivePolicy: policy({ routes: { ...routes, tool_arguments: { engines: [controller] }, workflow_transition: { engines: [controller] } } }),
  });
  const workflowInput = {
    ...input(),
    agent: configured,
    availableTools: [
      { name: 'read', description: 'Read state' },
      { name: 'send_task', description: 'Hand off current work' },
    ],
    toolArgumentSchemas: {
      read: { type: 'object', properties: {} },
      send_task: {
        type: 'object',
        properties: { instruction: { const: 'mission' }, targetStepId: { enum: ['next'] } },
        required: ['instruction', 'targetStepId'],
      },
    },
    workflowTransitions: [{ kind: 'CONTINUE' as const, targetStepId: 'next', label: 'Next' }],
  };
  it('does not hand off before the selected ordinary tool executes', async () => {
    const h = harness();
    const outcome = await h.coordinator.prepareTurn(workflowInput);
    expect(outcome.materializedToolRouting?.toolName).toBe('read');
    expect(outcome.materializedWorkflowTransition).toBeUndefined();
    expect(h.calls.some((call) => call.request.domain === 'workflow_transition')).toBe(false);
  });
  it('selects the workflow destination once after send_task and skips competing argument selection', async () => {
    const h = harness(async (_id, request) => {
      const answer = selected(request);
      if (request.space.questions.some((q) => q.id === 'tool_choice'))
        answer.selections = [{ questionId: 'tool_choice', candidateId: 'tool:send_task', label: 'send_task' }];
      return answer;
    });
    const outcome = await h.coordinator.prepareTurn(workflowInput);
    expect(outcome.materializedWorkflowTransition).toMatchObject({ kind: 'CONTINUE', targetStepId: 'next' });
    expect(h.calls.map((call) => call.request.domain)).toEqual(['tool_routing', 'tool_routing', 'workflow_transition']);
    expect(outcome.prefilledToolArgs).toBeUndefined();
  });
});
