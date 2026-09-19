import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { DecisionValidationService } from '@/server/lilka/cognitive-runtime/domain/services/decision-validation.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import type { DecisionRequest, DecisionResult, RuntimeStateSnapshot } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';

const builder = new DecisionCandidateBuilderService();
const states = new RuntimeStateBuilderService();
const agent = { id: 'agent-1', decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'fake', toolUseMode: 'direct' } as AgentEntity;
const state = (extra: Partial<RuntimeStateSnapshot> = {}): RuntimeStateSnapshot => ({
  stateVersion: 'initial',
  availableTools: [{ name: 'read', description: 'read' }],
  permissions: { toolUseMode: 'direct', toolPermissionCount: 1 },
  ...extra,
});
function answer(request: DecisionRequest, choices: Record<string, string>, extra: Partial<DecisionResult> = {}): DecisionResult {
  return {
    domain: request.domain,
    confidence: 0.99,
    backend: 'fake',
    durationMs: 0,
    selections: Object.entries(choices).map(([questionId, candidateId]) => ({ questionId, candidateId, label: candidateId })),
    ...extra,
  };
}
function harness(decide: (request: DecisionRequest) => Promise<DecisionResult> | DecisionResult, fanOut = true) {
  const events: Array<{ kind: string; data: any }> = [];
  const telemetry = Object.fromEntries(
    ['Requested', 'Completed', 'Error', 'Stale', 'FallbackSystem2', 'AuthorityMaterialized', 'AuthoritySkipped'].map((kind) => [
      `record${kind}`,
      async (data: unknown) => {
        events.push({ kind, data });
      },
    ]),
  );
  const runtime = new DecisionOrchestratorService(
    states,
    builder,
    {
      resolve: async () => ({ entity: { backendKind: 'fake' }, adapter: { decide, supportsSpeculativeFanOut: () => fanOut } }),
    } as never,
    telemetry as never,
    { warn: () => {} } as never,
  );
  return { runtime, events };
}

describe('decision safety from execution-strategy spec CRP-10 through CRP-15', () => {
  test('invalid non-stale result cannot materialize an unselected tool', async () => {
    const { runtime } = harness((request) => answer(request, {}, { routingAction: 'INVOKE_TOOL', selectedToolName: 'read' }));
    const outcome = await runtime.runDomainCycle({ agent, domain: 'tool_routing', state: state() });
    expect(outcome?.fallbackSystem2).toBe(true);
    expect(outcome?.materialized).toBe(false);
  });

  test('backend convenience fields cannot contradict authorized selections', async () => {
    const { runtime } = harness((request) => answer(request, { routing_action: 'INVOKE_TOOL', tool_choice: 'tool:read' }, { selectedToolName: 'destroy' }));
    const outcome = await runtime.runDomainCycle({ agent, domain: 'tool_routing', state: state() });
    expect(outcome?.fallbackSystem2).toBe(true);
    expect(outcome?.materialized).toBe(false);
  });

  test('selection-only backend results are materialized from candidate metadata', async () => {
    const { runtime } = harness((request) => answer(request, { routing_action: 'INVOKE_TOOL', tool_choice: 'tool:read' }));
    const outcome = await runtime.runDomainCycle({ agent, domain: 'tool_routing', state: state() });
    expect(outcome?.result?.routingAction).toBe('INVOKE_TOOL');
    expect(outcome?.result?.selectedToolName).toBe('read');
    expect(outcome?.materialized).toBe(true);
  });

  test('closed arguments retain boolean, number and null JSON values', async () => {
    const { runtime } = harness((request) => answer(request, { 'arg:flag': 'value:true', 'arg:count': 'value:2', 'arg:empty': 'value:null' }));
    const outcome = await runtime.runDomainCycle({
      agent,
      domain: 'tool_args_closed',
      context: { selectedToolName: 'read' },
      state: state({
        toolArgumentSchemas: { read: { type: 'object', properties: { flag: { type: 'boolean' }, count: { enum: [2, 3] }, empty: { const: null } } } },
      }),
    });
    expect(outcome?.result?.closedArgs).toEqual({ flag: true, count: 2, empty: null });
    expect(outcome?.materialized).toBe(true);
  });

  test('undeclared args and any extra subagent id invalidate a plan', () => {
    const validator = new DecisionValidationService();
    const subState = state({ availableAgents: [{ agentId: 'allowed' as never, name: 'Allowed' }] });
    const subSpace = builder.buildSubagentRoutingSpace(subState);
    const invalidPlan = answer(
      { domain: 'subagent_routing' } as DecisionRequest,
      { subagent_strategy: 'parallel', subagent_choice: 'agent:allowed' },
      {
        subagentPlan: { agentIds: ['allowed', 'unauthorized'] as never, count: 2, strategy: 'parallel' },
      },
    );
    expect(validator.revalidateBeforeMaterialize('subagent_routing', invalidPlan, subState, subSpace).valid).toBe(false);
    const argState = state({ toolArgumentSchemas: { read: { properties: { mode: { enum: ['safe'] } } } } });
    const argSpace = builder.buildClosedArgsSpace(argState, 'read');
    const invalidArgs = answer(
      { domain: 'tool_args_closed' } as DecisionRequest,
      { 'arg:mode': 'value:safe' },
      { closedArgs: { mode: 'safe', command: 'destroy' } },
    );
    expect(validator.revalidateBeforeMaterialize('tool_args_closed', invalidArgs, argState, argSpace, { selectedToolName: 'read' }).valid).toBe(false);
  });

  test('fan-out discards conditional answers from the branch that was not selected', async () => {
    const { runtime } = harness((request) => answer(request, { routing_action: 'SYSTEM_2', tool_choice: 'tool:read' }));
    const outcome = await runtime.runDomainCycle({ agent, domain: 'tool_routing', state: state() });
    expect(outcome?.result?.selections).toEqual([{ questionId: 'routing_action', candidateId: 'SYSTEM_2', label: 'Deliberate with generative model' }]);
    expect(outcome?.result?.selectedToolName).toBeUndefined();
    expect(outcome?.materialized).toBe(false);
  });

  for (const mode of ['unsupported', 'policy-disabled'] as const) {
    test(`conditional questions run sequentially when fan-out is ${mode}`, async () => {
      const requested: string[][] = [];
      const { runtime } = harness((request) => {
        requested.push(request.space.questions.map((question) => question.id));
        const id = request.space.questions[0]!.id;
        return answer(request, { [id]: id === 'routing_action' ? 'INVOKE_TOOL' : 'tool:read' });
      }, mode !== 'unsupported');
      const configured = mode === 'policy-disabled' ? ({ ...agent, decisionPolicy: { preferSpeculativeFanOut: false } } as AgentEntity) : agent;
      const outcome = await runtime.runDomainCycle({ agent: configured, domain: 'tool_routing', state: state() });
      expect(requested).toEqual([['routing_action'], ['tool_choice']]);
      expect(outcome?.result?.selectedToolName).toBe('read');
      expect(outcome?.result?.fanOutUsed).toBe(false);
      expect(outcome?.materialized).toBe(true);
    });
  }

  test('sequential execution skips inactive branches and retains external closed-args parents', async () => {
    const requested: string[][] = [];
    const { runtime } = harness((request) => {
      requested.push(request.space.questions.map((question) => question.id));
      const id = request.space.questions[0]!.id;
      return answer(request, { [id]: id === 'routing_action' ? 'SYSTEM_2' : 'value:safe' });
    }, false);
    await runtime.runDomainCycle({ agent, domain: 'tool_routing', state: state() });
    const outcome = await runtime.runDomainCycle({
      agent,
      domain: 'tool_args_closed',
      context: { selectedToolName: 'read' },
      state: state({ toolArgumentSchemas: { read: { properties: { mode: { enum: ['safe'] } } } } }),
    });
    expect(requested).toEqual([['routing_action'], ['arg:mode']]);
    expect(outcome?.result?.closedArgs).toEqual({ mode: 'safe' });
  });

  test('refresh rebuilds candidates before bounded retry and reports fresh state', async () => {
    const observed: string[][] = [];
    const { runtime } = harness((request) => {
      observed.push(request.state.availableTools.map((tool) => tool.name));
      const tool = request.state.availableTools[0]!.name;
      return answer(request, { routing_action: 'INVOKE_TOOL', tool_choice: `tool:${tool}` });
    });
    const fresh = state({ stateVersion: 'fresh', availableTools: [{ name: 'new', description: 'new' }] });
    const outcome = await runtime.runDomainCycle({ agent, domain: 'tool_routing', state: state(), refreshState: () => fresh });
    expect(observed).toEqual([['read'], ['new']]);
    expect(outcome?.state).toEqual(fresh);
    expect(outcome?.result?.selectedToolName).toBe('new');
    expect(outcome?.materialized).toBe(true);
  });

  test('runtime deadline rejects a backend that never settles and aborts its signal', async () => {
    let backendSignal: AbortSignal | undefined;
    const { runtime } = harness((request) => {
      backendSignal = request.abortSignal;
      return new Promise(() => {});
    });
    const outcome = await runtime.runDomainCycle({
      agent: { ...agent, decisionPolicy: { inlineTimeoutMs: 15 } } as AgentEntity,
      domain: 'tool_routing',
      state: state(),
    });
    expect(outcome?.fallbackSystem2).toBe(true);
    expect(outcome?.materialized).toBe(false);
    expect(backendSignal?.aborted).toBe(true);
  });

  test('cancellation interrupts an uncooperative backend and prevents materialization', async () => {
    const controller = new AbortController();
    const { runtime } = harness(() => {
      controller.abort();
      return new Promise(() => {});
    });
    await expect(runtime.runDomainCycle({ agent, domain: 'tool_routing', state: state(), abortSignal: controller.signal })).rejects.toThrow();
  });

  test('snapshot version includes schema content and permission modes', () => {
    const input = {
      agent,
      availableTools: [{ name: 'read', description: 'read' }],
      toolPermissionCount: 1,
      toolArgumentSchemas: { read: { properties: { mode: { enum: ['safe'] } } } },
    };
    const original = states.build(input);
    expect(states.build({ ...input, toolArgumentSchemas: { read: { properties: { mode: { enum: ['other'] } } } } }).stateVersion).not.toBe(
      original.stateVersion,
    );
    expect(states.build({ ...input, agent: { ...agent, toolUseMode: 'discovery' } as AgentEntity }).stateVersion).not.toBe(original.stateVersion);
  });

  test('runtime does not offer tool/delegation/completion without the corresponding capabilities', () => {
    const routing = builder.buildToolRoutingSpace(state({ availableTools: [], constraints: { allowCompletion: false } }));
    expect(routing.questions.find((question) => question.id === 'routing_action')?.options.map((option) => option.id)).toEqual(['SYSTEM_2']);
    expect(routing.questions.some((question) => question.id === 'tool_choice')).toBe(false);
    expect(builder.buildWorkflowTransitionSpace(state()).questions[0]?.options.map((option) => option.id)).toEqual(['SYSTEM_2']);
  });
  test('subagent count and conditional slots select multiple distinct authorized agents', async () => {
    const { runtime } = harness((request) =>
      answer(request, {
        subagent_strategy: 'parallel',
        subagent_count: 'count:3',
        subagent_choice: 'agent:a',
        'subagent_choice:2:2': 'agent:a',
        'subagent_choice:3:2': 'agent:b',
        'subagent_choice:3:3': 'agent:c',
      }),
    );
    const outcome = await runtime.runDomainCycle({
      agent,
      domain: 'subagent_routing',
      state: state({ availableAgents: ['a', 'b', 'c'].map((id) => ({ agentId: id as never, name: id })), constraints: { maxParallelSubagents: 3 } }),
    });
    expect(outcome?.result?.subagentPlan).toEqual({ agentIds: ['a', 'b', 'c'], count: 3, strategy: 'parallel' });
    expect(outcome?.result?.selections.some((selection) => selection.questionId === 'subagent_choice:2:2')).toBe(false);
    expect(outcome?.materialized).toBe(true);
  });

  test('knowledge gating selects a known subset instead of forcing one chunk', async () => {
    const { runtime } = harness((request) =>
      answer(request, { 'knowledge_chunk:a': 'chunk:a', 'knowledge_chunk:b': 'IGNORE', 'knowledge_chunk:c': 'chunk:c' }),
    );
    const outcome = await runtime.runDomainCycle({
      agent,
      domain: 'knowledge_gate',
      state: state({ knowledgeCandidates: ['a', 'b', 'c'].map((id) => ({ chunkId: id as never, score: 0.9 })) }),
    });
    expect(outcome?.result?.selectedChunkIds).toEqual(['a', 'c']);
    expect(outcome?.fallbackSystem2).toBe(false);
  });

  test('registry failure and registry timeout use the same safe fallback boundary', async () => {
    for (const resolve of [
      async () => {
        throw new Error('secret_unavailable');
      },
      () => new Promise(() => {}),
    ]) {
      const telemetry = Object.fromEntries(['Error', 'Requested'].map((kind) => [`record${kind}`, async () => {}]));
      const runtime = new DecisionOrchestratorService(states, builder, { resolve } as never, telemetry as never, { warn: () => {} } as never);
      const outcome = await runtime.runDomainCycle({
        agent: { ...agent, decisionPolicy: { inlineTimeoutMs: 10 } } as AgentEntity,
        domain: 'tool_routing',
        state: state(),
      });
      expect(outcome?.fallbackSystem2).toBe(true);
      expect(outcome?.materialized).toBe(false);
    }
  });
  test('all selected subagent ids and the runtime count limit are revalidated against current state', () => {
    const validator = new DecisionValidationService();
    const original = state({ availableAgents: ['a', 'b'].map((id) => ({ agentId: id as never, name: id })), constraints: { maxParallelSubagents: 2 } });
    const space = builder.buildSubagentRoutingSpace(original);
    const result = answer({ domain: 'subagent_routing' } as DecisionRequest, {
      subagent_strategy: 'parallel',
      subagent_count: 'count:2',
      subagent_choice: 'agent:a',
      'subagent_choice:2:2': 'agent:b',
    });
    const revoked = { ...original, availableAgents: [original.availableAgents![0]!] };
    expect(validator.revalidateBeforeMaterialize('subagent_routing', result, revoked, space)).toMatchObject({
      valid: false,
      stale: true,
      reason: 'subagent_no_longer_available',
    });
    expect(validator.revalidateBeforeMaterialize('subagent_routing', result, { ...original, constraints: { maxParallelSubagents: 1 } }, space)).toMatchObject({
      valid: false,
      stale: true,
      reason: 'subagent_count_exceeds_constraints',
    });
  });

  test('snapshot changes when the order of execution artifacts changes', () => {
    const input = {
      agent,
      availableTools: [],
      toolPermissionCount: 0,
      artifacts: [
        { kind: 'tool-result', summary: 'first' },
        { kind: 'tool-result', summary: 'second' },
      ],
    };
    expect(states.build(input).stateVersion).not.toBe(states.build({ ...input, artifacts: [...input.artifacts].reverse() }).stateVersion);
  });

  test('closed enum candidates distinguish JSON strings from numbers and obey boolean enums', () => {
    const space = builder.buildClosedArgsSpace(
      state({ toolArgumentSchemas: { read: { properties: { mixed: { enum: [1, '1'] }, enabled: { type: 'boolean', enum: [true] } } } } }),
      'read',
    );
    const mixed = space.questions.find((question) => question.id === 'arg:mixed')?.options.filter((option) => option.kind === 'arg_value') ?? [];
    expect(new Set(mixed.map((option) => option.id)).size).toBe(2);
    expect(mixed.map((option) => option.metadata?.value)).toEqual([1, '1']);
    expect(
      space.questions
        .find((question) => question.id === 'arg:enabled')
        ?.options.filter((option) => option.kind === 'arg_value')
        .map((option) => option.metadata?.value),
    ).toEqual([true]);
  });
  test('subagent selection rejects duplicate authorized ids instead of inflating the count', async () => {
    const { runtime } = harness((request) =>
      answer(request, { subagent_strategy: 'parallel', subagent_count: 'count:2', subagent_choice: 'agent:a', 'subagent_choice:2:2': 'agent:a' }),
    );
    const outcome = await runtime.runDomainCycle({
      agent,
      domain: 'subagent_routing',
      state: state({ availableAgents: ['a', 'b'].map((id) => ({ agentId: id as never, name: id })) }),
    });
    expect(outcome?.fallbackSystem2).toBe(true);
    expect(outcome?.materialized).toBe(false);
  });

  test('knowledge subset supports zero chunks and rejects external chunk ids', async () => {
    const available = state({ knowledgeCandidates: ['a', 'b'].map((id) => ({ chunkId: id as never, score: 0.9 })) });
    const none = harness((request) => answer(request, { 'knowledge_chunk:a': 'IGNORE', 'knowledge_chunk:b': 'IGNORE' }));
    const accepted = await none.runtime.runDomainCycle({ agent, domain: 'knowledge_gate', state: available });
    expect(accepted?.result?.selectedChunkIds).toEqual([]);
    expect(accepted?.fallbackSystem2).toBe(false);
    const unknown = harness((request) => answer(request, { 'knowledge_chunk:a': 'chunk:external', 'knowledge_chunk:b': 'IGNORE' }));
    const rejected = await unknown.runtime.runDomainCycle({ agent, domain: 'knowledge_gate', state: available });
    expect(rejected?.fallbackSystem2).toBe(true);
    expect(rejected?.materialized).toBe(false);
  });
});
