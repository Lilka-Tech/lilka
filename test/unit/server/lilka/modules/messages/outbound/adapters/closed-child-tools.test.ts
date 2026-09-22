import { expect, test } from 'bun:test';
import { asSchema } from 'ai';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import {
  buildClosedChildTools,
  CLOSED_DELEGATION_TOOL_NAME,
  createClosedChildBudget,
  resolveClosedDelegation,
} from '@/server/lilka/messages/outbound/adapters/closed-child-tools';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import { CognitivePolicySchema, resolveChildExecutionLimits } from '@/server/shared/types/cognitive-policy';

const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'];
const engineId = '00000000-0000-4000-8000-000000000011';
function closed(id: string): AgentEntity {
  const model = { id: engineId, name: 'configured-engine', provider: { name: 'test' } };
  return {
    id,
    systemPrompt: 'Use the authorized finite actions.',
    resolvedExecutionSequence: [{ type: 'model', id: engineId, entity: model }],
    cognitivePolicy: CognitivePolicySchema.parse({ version: 1, controller: 'closed', routes: { loop: { engines: [{ kind: 'decision', id: engineId }] } } }),
  } as AgentEntity;
}
function fixture() {
  const children = new Map(ids.slice(1).map((id) => [id, closed(id)]));
  let bindings = Object.fromEntries(ids.slice(1).map((id, i) => [`ask_advisor_${i}`, { advisorAgentId: id, advisorName: `Advisor ${i}` }]));
  const invoked: string[] = [];
  const events: unknown[] = [];
  const input: Parameters<typeof buildClosedChildTools>[0] = {
    parentAgent: closed(ids[0]),
    goal: 'Record the exact approved state.',
    depth: 0,
    budget: createClosedChildBudget(),
    advisorBindings: bindings,
    loadAdvisor: async (id) => {
      const child = children.get(id);
      if (!child) throw new Error('Missing child');
      return child;
    },
    refreshAdvisorBindings: async () => bindings,
    advisorExecutor: {
      async *consultAdvisorStream(params) {
        invoked.push(params.advisorRef.id);
        yield { type: 'advisor-start', advisorSessionId: 'session', advisorId: params.advisorRef.id, advisorName: 'Advisor', depth: params.depth };
        return { text: params.question };
      },
    },
    userSettings: {} as never,
    onEvent: (event) => {
      events.push(event);
    },
  };
  return {
    input,
    children,
    invoked,
    events,
    revoke: () => {
      bindings = {};
    },
  };
}
const execution = { toolCallId: 'call', messages: [] };
async function call(tool: Awaited<ReturnType<typeof buildClosedChildTools>>[string], args: Record<string, unknown>) {
  if (!tool.execute) throw new Error('Executable child tool missing');
  const output = await tool.execute(args, execution);
  if (!output || typeof output !== 'object' || !(Symbol.asyncIterator in output)) return output;
  let final: unknown;
  for await (const value of output) final = value;
  return final;
}

test('CRU-09/22 finite named missions use schema literals and execute two distinct children with returned events/results', async () => {
  const f = fixture();
  const tools = await buildClosedChildTools(f.input);
  const schema = await asSchema(tools.ask_advisor_0.inputSchema).jsonSchema;
  expect(schema).toMatchObject({ properties: { question: { const: f.input.goal } }, additionalProperties: false });
  const results = await Promise.all(
    Object.entries(tools)
      .filter(([name]) => name !== CLOSED_DELEGATION_TOOL_NAME)
      .map(([, tool]) => call(tool, { question: f.input.goal })),
  );
  expect(results.map((result) => (result as { text: string }).text)).toEqual([f.input.goal, f.input.goal]);
  expect(results.map((result) => (result as { agentId: string }).agentId)).toEqual(ids.slice(1));
  expect(results.every((result) => (result as { parentRunId: string }).parentRunId === ids[0])).toBe(true);
  expect(f.invoked.sort()).toEqual(ids.slice(1));
  expect(f.events).toHaveLength(2);
  const refreshed = await buildClosedChildTools(f.input);
  await expect(call(refreshed.ask_advisor_0, { question: f.input.goal })).rejects.toThrow('duplicate_child');
});

test('HAR-29/49 stale permission or a changed child Engine plan prevents any effect', async () => {
  for (const mutation of ['revoke', 'engine'] as const) {
    const f = fixture();
    const tools = await buildClosedChildTools(f.input);
    if (mutation === 'revoke') f.revoke();
    else f.children.get(ids[1])!.resolvedExecutionSequence![0].id = 'changed-engine';
    await expect(call(tools.ask_advisor_0, { question: f.input.goal })).rejects.toThrow(
      mutation === 'revoke' ? 'child_permission_revoked' : 'child_plan_changed',
    );
    expect(f.invoked).toEqual([]);
  }
});

test('CRU-09/22 an open or altered mission is rejected before the child is invoked', async () => {
  const f = fixture();
  const tools = await buildClosedChildTools(f.input);
  await expect(call(tools.ask_advisor_0, { question: 'Invent new content' })).rejects.toThrow('open_child_mission');
  expect(f.invoked).toEqual([]);
});

test('CRU-22/23 count and depth constraints persist across capability refreshes', async () => {
  const f = fixture();
  f.input.budget = createClosedChildBudget(1, 1);
  const tools = await buildClosedChildTools(f.input);
  await call(tools.ask_advisor_0, { question: f.input.goal });
  const refreshed = await buildClosedChildTools(f.input);
  await expect(call(refreshed.ask_advisor_1, { question: f.input.goal })).rejects.toThrow('child_count_limit');
  expect(await buildClosedChildTools({ ...f.input, depth: 2 })).toEqual({});
  expect(f.invoked).toEqual([ids[1]]);
});

test('COMP-06 explicit composition allows four iterative consultations but retains configured total and ancestor depth bounds', async () => {
  const f = fixture();
  f.input.parentAgent.cognitivePolicy!.children = { namedPolicy: 'own', dynamicPolicy: 'inherit_snapshot', maxCalls: 4, maxConcurrent: 1, maxDepth: 6 };
  const limits = resolveChildExecutionLimits(f.input.parentAgent.cognitivePolicy);
  f.input.budget = createClosedChildBudget(limits.maxCalls, limits.maxConcurrent);
  f.input.maxDepth = limits.maxDepth;
  f.input.depth = 3;
  Object.assign(f.input.advisorBindings.ask_advisor_0, { advisorPolicy: AdvisorPolicySchema.parse({ limits: { maxCalls: 5, maxDepth: 6 } }) });
  for (let index = 0; index < 4; index++) {
    const refreshed = await buildClosedChildTools(f.input);
    await call(refreshed.ask_advisor_0, { question: f.input.goal });
  }
  expect(f.invoked).toEqual([ids[1], ids[1], ids[1], ids[1]]);
  const exhausted = await buildClosedChildTools(f.input);
  await expect(call(exhausted.ask_advisor_0, { question: f.input.goal })).rejects.toThrow('child_count_limit');
  expect(await buildClosedChildTools({ ...f.input, maxDepth: 3 })).toEqual({});
});

test('CRU-22/23 concurrency is bounded and cancellation closes an in-flight child stream', async () => {
  const f = fixture();
  f.input.budget = createClosedChildBudget(3, 1);
  const controller = new AbortController();
  f.input.abortSignal = controller.signal;
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const start = new Promise<void>((resolve) => {
    started = resolve;
  });
  let closed = false;
  f.input.advisorExecutor = {
    async *consultAdvisorStream() {
      try {
        started();
        await waiting;
        yield { type: 'advisor-error', advisorSessionId: 'session', depth: 1, error: 'cancelled' };
        return { text: '' };
      } finally {
        closed = true;
      }
    },
  };
  const tools = await buildClosedChildTools(f.input);
  const first = call(tools.ask_advisor_0, { question: f.input.goal });
  await start;
  await expect(call(tools.ask_advisor_1, { question: f.input.goal })).rejects.toThrow('child_concurrency_limit');
  controller.abort(new Error('Cancelled'));
  release();
  await expect(first).rejects.toThrow('Cancelled');
  expect(closed).toBe(true);
  expect(f.input.budget.active.size).toBe(0);
});

test('CRU-09/22 dynamic closed worker uses only runtime-supplied mission/instructions and rechecks its grant', async () => {
  const f = fixture();
  let permitted = true;
  const received: unknown[] = [];
  f.input.dynamic = {
    model: {} as never,
    isStillPermitted: async () => permitted,
    executor: {
      async *executeSubagentStream(params) {
        received.push(params);
        yield { type: 'subagent-start', subagentId: 'worker', depth: params.depth, role: 'worker' };
        return { text: params.prompt };
      },
      async *executeTeamStream() {
        yield { type: 'subagent-error', subagentId: 'unexpected', depth: 0, error: 'Unexpected team generation' };
        throw new Error('Unexpected team generation');
      },
    },
  };
  const tools = await buildClosedChildTools(f.input);
  const args = { prompt: f.input.goal, systemPrompt: f.input.parentAgent.systemPrompt };
  await expect(call(tools.spawn_subagent, { ...args, systemPrompt: 'New generated mission' })).rejects.toThrow('open_child_mission');
  permitted = false;
  await expect(call(tools.spawn_subagent, args)).rejects.toThrow('child_permission_revoked');
  permitted = true;
  expect(await call(tools.spawn_subagent, args)).toEqual({ text: f.input.goal });
  expect(received).toHaveLength(1);
});

test.each(['parallel', 'sequential'] as const)(
  'CRU-22/23 a materialized %s plan executes distinct children in the declared order/concurrency',
  async (strategy) => {
    const f = fixture();
    const order: string[] = [];
    let active = 0;
    let maximum = 0;
    f.input.advisorExecutor = {
      async *consultAdvisorStream(params) {
        active++;
        maximum = Math.max(maximum, active);
        order.push(`start:${params.advisorRef.id}`);
        yield { type: 'advisor-start', advisorSessionId: params.advisorRef.id, advisorId: params.advisorRef.id, advisorName: 'Closed', depth: 1 };
        await new Promise((resolve) => setTimeout(resolve, 5));
        active--;
        order.push(`done:${params.advisorRef.id}`);
        return { text: params.advisorRef.id };
      },
    };
    const tools = await buildClosedChildTools(f.input);
    const plan = { agentIds: ids.slice(1), count: 2, strategy };
    expect(resolveClosedDelegation(plan as never, tools)).toEqual({ kind: 'tool', toolName: CLOSED_DELEGATION_TOOL_NAME, input: plan });
    expect(await call(tools[CLOSED_DELEGATION_TOOL_NAME], plan)).toMatchObject({ text: ids.slice(1).join('\n\n') });
    expect(maximum).toBe(strategy === 'parallel' ? 2 : 1);
    if (strategy === 'sequential') expect(order).toEqual([`start:${ids[1]}`, `done:${ids[1]}`, `start:${ids[2]}`, `done:${ids[2]}`]);
    expect(f.events).toHaveLength(2);
  },
);

test('CRU-13/23 invalid, duplicated or stale child plans cannot partially execute', async () => {
  const f = fixture();
  const tools = await buildClosedChildTools(f.input);
  for (const agentIds of [
    [ids[1], ids[1]],
    [ids[1], ids[0]],
  ])
    await expect(call(tools[CLOSED_DELEGATION_TOOL_NAME], { agentIds, count: 2, strategy: 'parallel' })).rejects.toThrow('invalid_child_plan');
  f.revoke();
  await expect(call(tools[CLOSED_DELEGATION_TOOL_NAME], { agentIds: ids.slice(1), count: 2, strategy: 'parallel' })).rejects.toThrow(
    'child_permission_revoked',
  );
  expect(f.invoked).toEqual([]);
  expect(resolveClosedDelegation({ agentIds: [], count: 0, strategy: 'parallel' }, {})).toBeUndefined();
});
