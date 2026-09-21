import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import type { DecisionRequest, DecisionResult } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

const agent = {
  id: 'agent',
  decisionModelId: 'fake',
  decisionMode: DecisionMode.AUTHORITY,
  executionStrategy: ExecutionStrategy.SYSTEM_1_FIRST,
  toolUseMode: 'direct',
  decisionPolicy: { enabledDomains: ['tool_routing', 'tool_args_closed'], maxStaleRetries: 0 },
} as unknown as AgentEntity;

function setup(select: (request: DecisionRequest) => DecisionResult) {
  const requests: DecisionRequest[] = [];
  const telemetry = new DecisionTelemetryService();
  const orchestrator = new DecisionOrchestratorService(
    new RuntimeStateBuilderService(),
    new DecisionCandidateBuilderService(),
    {
      resolve: async () => ({
        entity: { backendKind: 'fake', externalModelId: 'fake' },
        adapter: {
          supportsSpeculativeFanOut: () => true,
          decide: async (request: DecisionRequest) => {
            requests.push(request);
            return select(request);
          },
        },
      }),
    } as never,
    telemetry,
    { warn() {} } as never,
  );
  return { coordinator: new CognitiveRuntimeTurnCoordinator(orchestrator, telemetry), requests };
}
function choice(request: DecisionRequest, selections: Array<[string, string]>): DecisionResult {
  return {
    domain: request.domain,
    selections: selections.map(([questionId, candidateId]) => ({ questionId, candidateId, label: candidateId })),
    confidence: 1,
    backend: 'fake',
    durationMs: 0,
  };
}

describe('execution strategy coordinator (CRP-01/05/06/14/16)', () => {
  test('System 2 Only bypasses all decision domains even with an authority backend', async () => {
    const { coordinator, requests } = setup(() => {
      throw new Error('must not call System 1');
    });
    const result = await coordinator.prepareTurn({
      agent: { ...agent, executionStrategy: ExecutionStrategy.SYSTEM_2_ONLY },
      availableTools: [],
      toolPermissionCount: 0,
    });
    expect(result).toEqual({ shadowRecords: [] });
    expect(requests).toEqual([]);
  });

  test('passes full observable state into the versioned decision and returns typed closed args', async () => {
    const { coordinator, requests } = setup((request) =>
      choice(
        request,
        request.domain === 'tool_routing'
          ? [
              ['routing_action', 'INVOKE_TOOL'],
              ['tool_choice', 'tool:check'],
            ]
          : [['arg:enabled', 'value:true']],
      ),
    );
    const result = await coordinator.prepareTurn({
      agent,
      goal: 'check status',
      availableTools: [{ name: 'check', description: 'check' }],
      toolArgumentSchemas: { check: { type: 'object', properties: { enabled: { type: 'boolean' } }, required: ['enabled'] } },
      constraints: { allowCompletion: false, maxParallelSubagents: 2 },
      artifacts: [{ kind: 'tool-result', summary: 'previous result' }],
      toolPermissionCount: 1,
    });
    for (const request of requests) expect(request.state.goal).toBe('check status');
    expect(requests[0].state.artifacts).toEqual([{ kind: 'tool-result', summary: 'previous result' }]);
    expect(requests[0].state.constraints).toEqual({ allowCompletion: false, maxParallelSubagents: 2 });
    expect(requests[0].space.questions[0].options.some((option) => option.id === 'DONE')).toBe(false);
    expect(result.routingAction).toBe('INVOKE_TOOL');
    expect(result.materializedToolRouting?.toolName).toBe('check');
    expect(result.prefilledToolArgs).toEqual({ enabled: true });
  });

  test('System 1 First routes required open arguments to generation without inventing or executing them', async () => {
    const { coordinator, requests } = setup((request) =>
      request.domain === 'tool_routing'
        ? choice(request, [
            ['routing_action', 'INVOKE_TOOL'],
            ['tool_choice', 'tool:check'],
          ])
        : choice(request, [[request.space.questions[0]!.id, 'SYSTEM_2']]),
    );

    const result = await coordinator.prepareTurn({
      agent,
      goal: 'Check the status for the requested path',
      availableTools: [{ name: 'check', description: 'check a path' }],
      toolArgumentSchemas: { check: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
      toolPermissionCount: 1,
      constraints: { allowSystem2: true },
    });

    expect(result.materializedToolRouting).toEqual({ toolName: 'check', skipLlmToolSelection: true, closedArgs: undefined });
    expect(result.prefilledToolArgs).toBeUndefined();
    expect(result.unsupportedReason).toBeUndefined();
    expect(requests.map((request) => request.domain)).toEqual(['tool_routing', 'tool_args_closed']);
    expect(requests[1]?.space.questions).toEqual([expect.objectContaining({ id: 'closed_args', options: [expect.objectContaining({ id: 'SYSTEM_2' })] })]);
  });

  test('returns completion to the controller only after runtime permits it', async () => {
    const { coordinator } = setup((request) => choice(request, [['routing_action', 'DONE']]));
    const input = { agent: { ...agent, decisionPolicy: { enabledDomains: ['tool_routing'] as const as never } }, availableTools: [], toolPermissionCount: 0 };
    const initial = await coordinator.prepareTurn({ ...input, constraints: { allowCompletion: false } });
    expect(initial.routingAction).toBeUndefined();
    const completed = await coordinator.prepareTurn({ ...input, constraints: { allowCompletion: true } });
    expect(completed.routingAction).toBe('DONE');
  });

  test('refreshes the actual capabilities before applying a delayed decision', async () => {
    const { coordinator } = setup((request) =>
      choice(request, [
        ['routing_action', 'INVOKE_TOOL'],
        ['tool_choice', 'tool:check'],
      ]),
    );
    const result = await coordinator.prepareTurn({
      agent,
      availableTools: [{ name: 'check', description: '' }],
      toolPermissionCount: 1,
      refreshCapabilities: async () => ({ availableTools: [], toolArgumentSchemas: {}, toolPermissionCount: 0 }),
    });
    expect(result.materializedToolRouting).toBeUndefined();
    expect(result.routingAction).toBeUndefined();
  });
  test('preserves validated memory, subagent and workflow plans instead of discarding their routing', async () => {
    const { coordinator } = setup((request) =>
      choice(
        request,
        request.domain === 'memory_routing'
          ? [
              ['memory_action', 'SEARCH'],
              ['memory_scope', 'scope:USER'],
            ]
          : request.domain === 'workflow_transition'
            ? [['workflow_transition', 'step:review']]
            : [
                ['subagent_strategy', 'sequential'],
                ['subagent_count', 'count:1'],
                ['subagent_choice', 'agent:reviewer'],
              ],
      ),
    );
    const result = await coordinator.prepareTurn({
      agent: { ...agent, decisionPolicy: { enabledDomains: ['memory_routing', 'workflow_transition', 'subagent_routing'] } },
      availableTools: [],
      toolPermissionCount: 1,
      availableAgents: [{ agentId: 'reviewer' as never, name: 'Reviewer' }],
      memoryCandidates: [{ scope: 'USER', authorized: true }],
      workflowTransitions: [{ kind: 'CONTINUE', targetStepId: 'review', label: 'Review' }],
      constraints: { maxParallelSubagents: 1 },
    });
    expect(result.materializedMemoryRouting).toEqual({ action: 'SEARCH', scope: 'USER' });
    expect(result.materializedSubagentRouting).toEqual({ agentIds: ['reviewer'], count: 1, strategy: 'sequential' });
    expect(result.materializedWorkflowTransition).toEqual({ kind: 'CONTINUE', targetStepId: 'review' });
  });
  test('does not return a previously selected action after a later domain revokes capabilities', async () => {
    let refreshes = 0;
    const { coordinator } = setup((request) =>
      choice(
        request,
        request.domain === 'tool_routing'
          ? [
              ['routing_action', 'INVOKE_TOOL'],
              ['tool_choice', 'tool:check'],
            ]
          : [['arg:enabled', 'value:true']],
      ),
    );
    const availableTools = [{ name: 'check', description: '' }];
    const toolArgumentSchemas = { check: { type: 'object', properties: { enabled: { type: 'boolean' } }, required: ['enabled'] } };
    const result = await coordinator.prepareTurn({
      agent,
      availableTools,
      toolArgumentSchemas,
      toolPermissionCount: 1,
      refreshCapabilities: async () =>
        ++refreshes < 3
          ? { availableTools, toolArgumentSchemas, toolPermissionCount: 1 }
          : { availableTools: [], toolArgumentSchemas: {}, toolPermissionCount: 0 },
    });
    expect(result.materializedToolRouting).toBeUndefined();
    expect(result.prefilledToolArgs).toBeUndefined();
  });
});

describe('final capability refresh bounds (CRP-10/11/14)', () => {
  const availableTools = [{ name: 'check', description: 'Check status' }];
  const capabilities = { availableTools, toolPermissionCount: 1 };
  const finalRefreshAgent = {
    ...agent,
    decisionPolicy: { enabledDomains: ['tool_routing'], maxStaleRetries: 0, inlineTimeoutMs: 10 },
  } as AgentEntity;

  const selectTool = (request: DecisionRequest) =>
    choice(request, [
      ['routing_action', 'INVOKE_TOOL'],
      ['tool_choice', 'tool:check'],
    ]);

  test('propagates cancellation while the final refresh never settles', async () => {
    const { coordinator } = setup(selectTool);
    const controller = new AbortController();
    const reason = new Error('stop final refresh');
    let refreshes = 0;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    try {
      const prepared = coordinator.prepareTurn({
        ...capabilities,
        agent: finalRefreshAgent,
        abortSignal: controller.signal,
        refreshCapabilities: async () => {
          if (++refreshes === 1) return capabilities;
          queueMicrotask(() => controller.abort(reason));
          return new Promise<never>(() => {});
        },
      });
      const bounded = Promise.race([
        prepared,
        new Promise<never>((_, reject) => {
          watchdog = setTimeout(() => reject(new Error('test watchdog: final refresh remained pending')), 100);
        }),
      ]);
      await expect(bounded).rejects.toBe(reason);
      expect(refreshes).toBe(2);
    } finally {
      clearTimeout(watchdog);
    }
  });

  test('falls back without a selected action when the final refresh exceeds its deadline', async () => {
    const { coordinator } = setup(selectTool);
    let refreshes = 0;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    try {
      const prepared = coordinator.prepareTurn({
        ...capabilities,
        agent: finalRefreshAgent,
        refreshCapabilities: async () => (++refreshes === 1 ? capabilities : new Promise<never>(() => {})),
      });
      const result = await Promise.race([
        prepared,
        new Promise<never>((_, reject) => {
          watchdog = setTimeout(() => reject(new Error('test watchdog: final refresh remained pending')), 100);
        }),
      ]);
      expect(result.shadowRecords).toHaveLength(1);
      expect(result.shadowRecords[0].result.selectedToolName).toBe('check');
      expect(result.materializedToolRouting).toBeUndefined();
      expect(result.routingAction).toBeUndefined();
    } finally {
      clearTimeout(watchdog);
    }
  });
});
