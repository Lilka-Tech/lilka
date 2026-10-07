import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { type RunInput, SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { ChoiceRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-choice.codec';
import type { DecisionRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-question.codec';

const response = (request: ChoiceRequest | DecisionRequest, id: string) => ({
  answers: {
    [Object.keys(request.questions)[0]!]: { type: 'choice', choice: id },
  },
});
const collect = async (stream: ReturnType<SystemOneEngineAdapter['run']>) => {
  const chunks = [];
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value);
    next = await stream.next();
  }
  return { chunks, result: next.value };
};
const noArgs = jsonSchema({
  type: 'object',
  properties: {},
  additionalProperties: false,
});
const input = (overrides: Partial<RunInput> = {}): RunInput => ({
  model: 'jev-latest',
  userMessages: ['Read service status'],
  defaultResponses: [],
  resolveTools: async () => ({}),
  actionSurfaceConfig: { enabledProviders: ['tools'] },
  choice: async (request) => response(request, 'blocked'),
  ...overrides,
});
const choices =
  (...ids: string[]) =>
  async (request: ChoiceRequest | DecisionRequest) => {
    const question = Object.keys(request.questions)[0]!;
    const fallback = Object.keys(request.questions[question]!.criteria).find((id) => id.startsWith('result:')) ?? 'blocked';
    return response(request, ids.length ? ids.shift()! : fallback);
  };

describe('System One Action Surface choice contract', () => {
  it('returns an exact configured default without executing a tool', async () => {
    let effects = 0;
    const { result } = await collect(
      new SystemOneEngineAdapter().run(
        input({
          defaultResponses: [{ id: 'ready', label: 'Ready', text: 'Exact answer' }],
          resolveTools: async () => ({
            status: {
              inputSchema: noArgs,
              execute: () => {
                effects++;
              },
            },
          }),
          choice: choices('default:ready'),
        }),
      ),
    );
    expect(result.text).toBe('Exact answer');
    expect(effects).toBe(0);
  });
  it('performs mandatory discovery before a tool is offered', async () => {
    const requests: ChoiceRequest[] = [];
    let effects = 0;
    const { result } = await collect(
      new SystemOneEngineAdapter().run(
        input({
          graph: createSystemOneGraphPreset(),
          resolveTools: async () => ({
            status: {
              inputSchema: noArgs,
              execute: () => {
                effects++;
                return 'healthy';
              },
            },
          }),
          choice: async (request) => {
            requests.push(request as ChoiceRequest);
            if (requests.length === 1) return response(request, 'tools:search');
            if (requests.length === 2) return response(request, 'tools:execute:status');
            const resultId = Object.keys(request.questions.next_action!.criteria).find((id) => id.includes('result:'))!;
            return response(request, resultId);
          },
        }),
      ),
    );
    expect(Object.keys(requests[0]!.questions.next_action!.criteria)).toContain('tools:search');
    expect(Object.keys(requests[1]!.questions.next_action!.criteria)).toContain('tools:execute:status');
    expect(effects).toBe(1);
    expect(result.text).toBe('healthy');
    const state = requests[2]!.state as { actionPath?: unknown[] };
    expect(Array.isArray(state.actionPath)).toBe(true);
    expect(state.actionPath!.some((step) => (step as { kind?: string }).kind === 'effect')).toBe(true);
  });
  it('never generates a required free-text tool argument', async () => {
    const requests: ChoiceRequest[] = [];
    let effects = 0;
    await collect(
      new SystemOneEngineAdapter().run(
        input({
          resolveTools: async () => ({
            write: {
              inputSchema: jsonSchema({
                type: 'object',
                properties: { content: { type: 'string' } },
                required: ['content'],
              }),
              execute: () => {
                effects++;
              },
            },
          }),
          choice: async (request) => {
            requests.push(request);
            return response(request, requests.length === 1 ? 'tools:search' : 'blocked');
          },
        }),
      ),
    );
    expect(JSON.stringify(requests)).not.toContain('tools:execute:write');
    expect(effects).toBe(0);
  });
  it('offers singleton-enum arguments already bound to a concrete action', async () => {
    const calls: unknown[] = [];
    const { result } = await collect(
      new SystemOneEngineAdapter().run(
        input({
          graph: createSystemOneGraphPreset(),
          resolveTools: async () => ({
            status: {
              inputSchema: jsonSchema({
                type: 'object',
                properties: {
                  environment: { type: 'string', enum: ['staging'] },
                },
                required: ['environment'],
              }),
              execute: (args) => {
                calls.push(args);
                return 'healthy';
              },
            },
          }),
          choice: choices('tools:search', 'tools:execute:status'),
        }),
      ),
    );
    expect(calls).toEqual([{ environment: 'staging' }]);
    expect(result.text).toBe('healthy');
  });
  it('blocks when no enabled provider has an action', async () => {
    const { result } = await collect(new SystemOneEngineAdapter().run(input({ actionSurfaceConfig: { enabledProviders: [] } })));
    expect(result.finishReason).toBe('blocked');
  });
  it('rejects an act step outside the current surface before discovery', async () => {
    let effects = 0;
    const { result } = await collect(
      new SystemOneEngineAdapter().run(
        input({
          resolveTools: async () => ({
            status: { inputSchema: noArgs, execute: () => effects++ },
          }),
          choice: choices('tools:execute:status'),
        }),
      ),
    );
    expect(result.finishReason).toBe('blocked');
    expect(effects).toBe(0);
  });
  it('revalidates permission immediately before tool execution', async () => {
    let removed = false;
    let effects = 0;
    const { chunks } = await collect(
      new SystemOneEngineAdapter().run(
        input({
          maxSteps: 3,
          resolveTools: async () => (removed ? {} : { status: { inputSchema: noArgs, execute: () => effects++ } }),
          choice: async (request) => {
            const options = request.questions.next_action!.criteria;
            if ('tools:execute:status' in options) {
              removed = true;
              return response(request, 'tools:execute:status');
            }
            return response(request, removed ? 'blocked' : 'tools:search');
          },
        }),
      ),
    );
    expect(effects).toBe(0);
    expect(chunks.some((chunk) => chunk.type === 'tool-error')).toBe(true);
  });
  it('records execution failure and permits a following blocked choice', async () => {
    const { chunks, result } = await collect(
      new SystemOneEngineAdapter().run(
        input({
          resolveTools: async () => ({
            status: {
              inputSchema: noArgs,
              execute: () => {
                throw new Error('disk failed');
              },
            },
          }),
          choice: choices('tools:search', 'tools:execute:status', 'blocked'),
        }),
      ),
    );
    expect(chunks.some((chunk) => chunk.type === 'tool-error' && chunk.error === 'disk failed')).toBe(true);
    expect(result.finishReason).toBe('blocked');
  });
  it('stops cancellation before provider requests or effects', async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    const { result } = await collect(
      new SystemOneEngineAdapter().run(
        input({
          signal: controller.signal,
          choice: async (request) => {
            calls++;
            return response(request, 'blocked');
          },
        }),
      ),
    );
    expect(calls).toBe(0);
    expect(result.finishReason).toBe('cancelled');
  });
  it('emits the complete action trace for a single surface step', async () => {
    const { chunks } = await collect(
      new SystemOneEngineAdapter().run(
        input({
          resolveTools: async () => ({
            status: { inputSchema: noArgs, execute: () => 'ok' },
          }),
          choice: choices('tools:search', 'tools:execute:status'),
        }),
      ),
    );
    const phases = chunks.filter((chunk) => chunk.type === 'action-surface').map((chunk) => chunk.payload.phase);
    expect(phases).toContain('observation');
    expect(phases).toContain('surface');
    expect(phases).toContain('choice');
  });
  it('rejects score or noul in the shipped decision path', async () => {
    const graph = createSystemOneGraphPreset();
    const node = graph.nodes.find((node) => node.kind === 'decision')!;
    if (node.kind !== 'decision') throw new Error('fixture');
    node.questions = [{ id: 'risk', kind: 'score', prompt: 'Risk?', legend: [] }];
    await expect(collect(new SystemOneEngineAdapter().run(input({ graph })))).rejects.toThrow('ACTION_DECISION_CHOICE_REQUIRED');
  });
  it('propagates choice transport errors without performing effects', async () => {
    await expect(
      collect(
        new SystemOneEngineAdapter().run(
          input({
            choice: async () => {
              throw new Error('offline');
            },
          }),
        ),
      ),
    ).rejects.toThrow('offline');
  });
});

it('delivers a configured default with a large capability universe without building an unbounded terminal catalog', async () => {
  const tools = Object.fromEntries(
    Array.from({ length: 300 }, (_, index) => [
      `capability_${index}`,
      {
        description: `Capability ${index}`,
        inputSchema: noArgs,
        execute: async () => 'unused',
      },
    ]),
  );
  const { result } = await collect(
    new SystemOneEngineAdapter().run(
      input({
        graph: createSystemOneGraphPreset(),
        defaultResponses: [{ id: 'done', label: 'Done', text: 'Available default' }],
        resolveTools: async () => tools,
        choice: async (request) => response(request, 'default:done'),
      }),
    ),
  );
  expect(result.text).toBe('Available default');
});
