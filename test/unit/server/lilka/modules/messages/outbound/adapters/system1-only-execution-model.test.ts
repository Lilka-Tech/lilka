import { describe, expect, test } from 'bun:test';
import { stepCountIs, streamText, tool } from 'ai';
import { z } from 'zod';
import { createCognitiveExecutionModel, type ExecutionDecision } from '@/server/lilka/messages/outbound/adapters/cognitive-execution-model';

async function run(decisions: ExecutionDecision[], options: { approval?: boolean; failDecision?: boolean } = {}) {
  const effects: unknown[] = [];
  const states: Array<{ allowCompletion: boolean; prompt: unknown }> = [];
  let providerRequests = 0;
  const tools = {
    record: tool({
      inputSchema: z.object({ enabled: z.boolean(), count: z.literal(2), target: z.null(), note: z.string().optional() }),
      needsApproval: options.approval,
      execute: async (input) => {
        effects.push(input);
        return { recorded: input, status: 'saved' };
      },
    }),
  };
  const model = await createCognitiveExecutionModel({
    allowSystem2: false,
    tools,
    decide: async ({ params, allowCompletion }) => {
      states.push({ allowCompletion, prompt: params.prompt });
      if (options.failDecision) throw new Error('decision backend down');
      return decisions.shift() ?? { kind: 'done' };
    },
    onProviderRequest: () => {
      providerRequests++;
    },
  });
  const result = streamText({ model, tools, prompt: 'Record the known status.', stopWhen: stepCountIs(4), maxRetries: 0 });
  const chunks = [];
  for await (const chunk of result.fullStream) chunks.push(chunk);
  return { effects, states, providerRequests, chunks, model, result };
}

const closed: ExecutionDecision = { kind: 'tool', toolName: 'record', input: { enabled: false, count: 2, target: null } };

describe('CRP-29/30/31/34 System 1 Only SDK execution', () => {
  test('runs a closed action and observes its result without a generative model', async () => {
    const result = await run([closed, { kind: 'done' }]);
    expect(result.effects).toEqual([{ enabled: false, count: 2, target: null }]);
    expect(result.states.map((state) => state.allowCompletion)).toEqual([false, true]);
    expect(JSON.stringify(result.states[0].prompt)).toContain('Record the known status.');
    expect(JSON.stringify(result.states[1].prompt)).toContain('saved');
    expect(result.chunks.filter((chunk) => chunk.type === 'tool-result')).toMatchObject([
      { toolName: 'record', output: { recorded: { enabled: false, count: 2, target: null }, status: 'saved' } },
    ]);
    expect(result.providerRequests).toBe(0);
    expect(await result.result.totalUsage).toMatchObject({ inputTokens: 0, outputTokens: 0, totalTokens: 0 });
  });

  test.each([
    [{ kind: 'system2' }, 'generation_required'],
    [{ kind: 'unsupported', reason: 'open_arguments', toolName: 'write' }, 'open_arguments'],
    [{ kind: 'tool', toolName: 'record', input: { enabled: 'false', count: 2, target: null } }, 'invalid_action'],
    [{ kind: 'tool', toolName: 'record', input: { enabled: false, count: 2, target: null, note: 'invented text' } }, 'invalid_action'],
    [{ kind: 'done' }, 'completion_without_result'],
  ] as Array<[ExecutionDecision, string]>)('fails closed for %j', async (decision, reason) => {
    const result = await run([decision]);
    expect(result.effects).toEqual([]);
    expect(result.providerRequests).toBe(0);
    expect(result.chunks.find((chunk) => chunk.type === 'error')).toMatchObject({
      error: { code: 'SYSTEM_1_ONLY_UNSUPPORTED', reason },
    });
    expect(result.chunks.some((chunk) => chunk.type === 'text-delta')).toBe(false);
  });

  test('preserves prior tool result when the next action needs open content', async () => {
    const result = await run([closed, { kind: 'unsupported', reason: 'open_arguments' }]);
    expect(result.effects).toEqual([{ enabled: false, count: 2, target: null }]);
    expect(result.chunks.filter((chunk) => chunk.type === 'tool-result')).toHaveLength(1);
    expect(result.chunks.find((chunk) => chunk.type === 'error')).toMatchObject({ error: { code: 'SYSTEM_1_ONLY_UNSUPPORTED', reason: 'open_arguments' } });
    expect(result.providerRequests).toBe(0);
  });

  test('decision failure cannot invoke the provider or invent completion', async () => {
    const result = await run([], { failDecision: true });
    expect(result.effects).toEqual([]);
    expect(result.chunks.find((chunk) => chunk.type === 'error')).toMatchObject({
      error: { code: 'SYSTEM_1_ONLY_UNSUPPORTED', reason: 'decision_unavailable' },
    });
    expect(result.providerRequests).toBe(0);
  });

  test('preserves SDK approval before executing a closed tool', async () => {
    const result = await run([closed], { approval: true });
    expect(result.effects).toEqual([]);
    expect(result.chunks.find((chunk) => chunk.type === 'tool-approval-request')).toMatchObject({ toolCall: { toolName: 'record', input: closed.input } });
    expect(result.providerRequests).toBe(0);
  });
});

test.each([
  [['one', 'two'], true],
  [['one', 'unknown'], false],
  [['one', 'one'], false],
  [['one', 'two', 'one'], false],
  [[], false],
] as Array<
  [string[], boolean]
>)('CRU-22 bounded finite child selection validates offered values/cardinality/uniqueness before effects: %j', async (agentIds, valid) => {
  const effects: unknown[] = [];
  const tools = {
    delegate: tool({
      inputSchema: z.object({
        agentIds: z
          .array(z.enum(['one', 'two']))
          .min(1)
          .max(2)
          .refine((ids) => new Set(ids).size === ids.length),
      }),
      execute: async (input) => {
        effects.push(input);
        return 'done';
      },
    }),
  };
  let calls = 0;
  const model = await createCognitiveExecutionModel({
    allowSystem2: false,
    tools,
    decide: async () => (calls++ === 0 ? { kind: 'tool', toolName: 'delegate', input: { agentIds } } : { kind: 'done' }),
  });
  const output = streamText({ model, tools, prompt: 'Delegate the finite plan.', stopWhen: stepCountIs(3), maxRetries: 0 });
  const chunks = [];
  for await (const chunk of output.fullStream) chunks.push(chunk);
  expect(effects).toEqual(valid ? [{ agentIds }] : []);
  expect(chunks.some((chunk) => chunk.type === 'error')).toBe(!valid);
});
