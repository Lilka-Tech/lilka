import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import type { SystemOnePendingInput } from '@/server/lilka/messages/domain/types/system-one-resume.types';
import { type RunInput, SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { ChoiceRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-choice.codec';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';

const engine = new SystemOneEngineAdapter();
const respond = (request: ChoiceRequest, id: string) => ({ answers: { [Object.keys(request.questions)[0]!]: { type: 'choice', choice: id } } });
const collect = async (stream: ReturnType<SystemOneEngineAdapter['run']>) => {
  const chunks = [];
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value);
    next = await stream.next();
  }
  return { chunks, result: next.value };
};
const noArgs = jsonSchema({ type: 'object', properties: {} });

describe('System One bounded action loop', () => {
  it('reads a grounded package.json through two Tools and returns that result without prose generation', async () => {
    const requests: ChoiceRequest[] = [];
    const effects: string[] = [];
    const tools: DomainToolSet = {
      file_list: {
        description: 'List directory',
        inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }),
        execute: (args: { path: string }) => {
          effects.push(`list:${args.path}`);
          return 'package.json\nREADME.md';
        },
      },
      file_read: {
        description: 'Read file',
        inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }),
        execute: (args: { path: string }) => {
          effects.push(`read:${args.path}`);
          return '{"@nestjs/core":"11.0.0"}';
        },
      },
    };
    const choices = ['tool:file_list', 'value:0', 'tool:file_read', 'value:0'];
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev-latest',
        systemPrompt: 'Use files as evidence.',
        userMessages: ['Qual versão do NestJS está sendo usada?'],
        defaultResponses: [],
        workspaceRoot: '.',
        resolveTools: async () => tools,
        choice: async (request) => {
          requests.push(request);
          const id =
            choices.shift() ??
            Object.keys(request.questions.next_action!.criteria)
              .filter((candidate) => candidate.startsWith('result:'))
              .at(-1)!;
          return respond(request, id);
        },
      }),
    );
    expect(effects).toEqual(['list:.', 'read:package.json']);
    expect(result.text).toBe('{"@nestjs/core":"11.0.0"}');
    expect(chunks.filter((chunk) => chunk.type === 'tool-result')).toHaveLength(2);
    expect(requests.filter((request) => request.questions.next_action)).toHaveLength(3);
    expect(requests[0]!.state).toMatchObject({
      instructions: { agent: 'Use files as evidence.' },
      userMessages: ['Qual versão do NestJS está sendo usada?'],
      observations: [],
    });
    expect(requests[4]!.state).toMatchObject({
      observations: [
        { ok: true, toolName: 'file_list' },
        { ok: true, toolName: 'file_read' },
      ],
    });
  });

  it('returns an exact configured default before any Tool', async () => {
    let effects = 0;
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Hi'],
        defaultResponses: [{ id: 'd3bd8e14-0ba2-469c-8f63-e0e4b2bd6b19', label: 'Greeting', text: 'Hello.' }],
        resolveTools: async () => ({
          ping: {
            inputSchema: noArgs,
            execute: () => {
              effects += 1;
              return 'pong';
            },
          },
        }),
        choice: async (request) => respond(request, 'default:d3bd8e14-0ba2-469c-8f63-e0e4b2bd6b19'),
      }),
    );
    expect(result.text).toBe('Hello.');
    expect(result.providerMetadata?.terminal).toEqual({ source: 'agent_default_response', responseId: 'd3bd8e14-0ba2-469c-8f63-e0e4b2bd6b19' });
    expect(chunks).toEqual([
      { type: 'text-delta', text: 'Hello.' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    expect(effects).toBe(0);
  });

  it('records Tool errors as observations and makes another next_action choice', async () => {
    const states: unknown[] = [];
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Try'],
        defaultResponses: [],
        resolveTools: async () => ({
          fail: {
            inputSchema: noArgs,
            execute: () => {
              throw new Error('disk failed');
            },
          },
        }),
        choice: async (request) => {
          states.push(request.state);
          return respond(request, states.length === 1 ? 'tool:fail' : 'blocked');
        },
      }),
    );
    expect(chunks.find((chunk) => chunk.type === 'tool-error')).toMatchObject({ toolName: 'fail', error: 'disk failed' });
    expect(states[1]).toMatchObject({ observations: [{ toolName: 'fail', ok: false, error: 'disk failed' }] });
    expect(result.finishReason).toBe('blocked');
    expect(result.text).toBe('Não foi possível atender ao pedido com as Tools disponíveis.');
    expect(result.providerMetadata?.terminal).toEqual({ source: 'blocked' });
  });

  it('stops a repeated completed effect and respects the step budget', async () => {
    let effects = 0;
    const tools = {
      ping: {
        inputSchema: noArgs,
        execute: () => {
          effects += 1;
          return 'pong';
        },
      },
    };
    const repeat = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Ping'],
        defaultResponses: [],
        resolveTools: async () => tools,
        choice: async (request) => respond(request, 'tool:ping'),
      }),
    );
    expect(repeat.result.finishReason).toBe('repeated_effect');
    expect(effects).toBe(1);
    const bounded = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Ping'],
        defaultResponses: [],
        resolveTools: async () => tools,
        maxSteps: 1,
        choice: async (request) => respond(request, 'tool:ping'),
      }),
    );
    expect(bounded.result.finishReason).toBe('step_limit');
  });

  it('stops a cancelled run before any effect', async () => {
    const signal = AbortSignal.abort();
    const result = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Ping'],
        defaultResponses: [],
        signal,
        resolveTools: async () => ({
          ping: {
            inputSchema: noArgs,
            execute: () => {
              throw new Error('unexpected');
            },
          },
        }),
        choice: async () => {
          throw new Error('unexpected');
        },
      }),
    );
    expect(result.result.finishReason).toBe('cancelled');
    expect(result.chunks).toEqual([]);
  });

  it('never sends more than 255 candidates after adding terminal actions', async () => {
    const tools = Object.fromEntries(Array.from({ length: 255 }, (_, index) => [`tool_${index}`, { inputSchema: noArgs }]));
    let count = 0;
    const result = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Stop'],
        defaultResponses: [],
        resolveTools: async () => tools,
        choice: async (request) => {
          count = Object.keys(request.questions.next_action!.criteria).length;
          return respond(request, 'blocked');
        },
      }),
    );
    expect(count).toBe(255);
    expect(result.result.finishReason).toBe('blocked');
  });
});

describe('configured System One graph', () => {
  const preset = () => createSystemOneGraphPreset();
  const input = (graph: DecisionGraphV1, overrides: Partial<RunInput> = {}): RunInput => ({
    model: 'jev-latest',
    userMessages: ['Do it'],
    defaultResponses: [],
    graph,
    resolveTools: async () => ({}),
    choice: async (request) => respond(request, 'blocked'),
    ...overrides,
  });

  it('executes the unedited preset blocked route', async () => {
    const { result } = await collect(engine.run(input(preset())));
    expect(result.finishReason).toBe('blocked');
    expect(result.text).toBe('Não foi possível atender ao pedido com as Tools disponíveis.');
    expect(result.providerMetadata?.graphRevision).toBe(0);
  });

  it('does not request next_action again after deleting the success repeat edge', async () => {
    const graph = preset();
    graph.edges = graph.edges.filter((edge) => edge.id !== 'repeat_after_tool');
    let requests = 0;
    let effects = 0;
    const { result } = await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => ({
            ping: {
              inputSchema: noArgs,
              execute: () => {
                effects += 1;
                return 'pong';
              },
            },
          }),
          choice: async (request) => {
            requests += 1;
            return respond(request, 'tool:ping');
          },
        }),
      ),
    );
    expect(requests).toBe(1);
    expect(effects).toBe(1);
    expect(result.finishReason).toBe('graph_complete');
  });

  it('persists a validated user-input checkpoint for an open Tool argument', async () => {
    const pending: string[] = [];
    let savedCheckpoint: SystemOnePendingInput | undefined;
    let effects = 0;
    const tools = async () => ({
      lookup: {
        inputSchema: jsonSchema({ type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }),
        execute: () => {
          effects += 1;
          return 'done';
        },
      },
    });
    const { chunks, result } = await collect(
      engine.run(
        input(preset(), {
          resolveTools: tools as any,
          choice: async (request) => respond(request, 'tool:lookup'),
          onInputRequest: async (checkpoint) => {
            pending.push(checkpoint.toolName);
            savedCheckpoint = checkpoint;
            return { version: 3 };
          },
        }),
      ),
    );
    expect(pending).toEqual(['lookup']);
    expect(savedCheckpoint?.graphNodeId).toBe('invoke_tool');
    expect(chunks.find((chunk) => chunk.type === 'closed-input-request')).toMatchObject({ type: 'closed-input-request', version: 3 });
    expect(result.finishReason).toBe('waiting_input');
    const resumed = await collect(
      new SystemOneEngineAdapter().run(
        input(preset(), {
          resolveTools: tools as any,
          choice: async (request) => {
            const resultId = Object.keys(request.questions.next_action.criteria).find((candidate) => candidate.startsWith('result:'));
            if (!resultId) throw new Error('Expected the resumed Tool result');
            return respond(request, resultId);
          },
          resume: { ...(savedCheckpoint as SystemOnePendingInput), values: { query: 'package' } },
        }),
      ),
    );
    expect(effects).toBe(1);
    expect(resumed.chunks.find((chunk) => chunk.type === 'tool-call')).toMatchObject({ toolCallId: savedCheckpoint?.toolCallId, input: { query: 'package' } });
    expect(resumed.result.providerMetadata?.graphRevision).toBe(0);
  });

  it('checkpoints a direct user-input Tool and resumes its saved call exactly once', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 7,
      entryNodeId: 'lookup',
      maxSteps: 3,
      maxProviderCalls: 1,
      nodes: [{ id: 'lookup', kind: 'tool', toolId: 'lookup', argumentSource: 'user_input' }],
      edges: [],
    };
    let checkpoint: SystemOnePendingInput | undefined;
    let providerCalls = 0;
    const tools = async () => ({
      lookup: {
        inputSchema: jsonSchema({ type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }),
        execute: ({ query }: { query: string }) => `found:${query}`,
      },
    });
    const waiting = await collect(
      engine.run(
        input(graph, {
          resolveTools: tools as any,
          choice: async () => {
            providerCalls += 1;
            return {};
          },
          onInputRequest: async (pending) => {
            checkpoint = pending;
            return { version: 2 };
          },
        }),
      ),
    );
    expect(waiting.result.finishReason).toBe('waiting_input');
    expect(checkpoint).toMatchObject({ graphNodeId: 'lookup', toolName: 'lookup' });
    expect(providerCalls).toBe(0);
    const resumed = await collect(
      engine.run(
        input(graph, {
          resolveTools: tools as any,
          choice: async () => {
            providerCalls += 1;
            return {};
          },
          resume: { ...(checkpoint as SystemOnePendingInput), values: { query: 'package' } },
        }),
      ),
    );
    expect(resumed.chunks.map((chunk) => chunk.type)).toEqual(['tool-call', 'tool-result']);
    expect(resumed.chunks[0]).toMatchObject({ toolCallId: checkpoint?.toolCallId, input: { query: 'package' } });
    expect(resumed.result.providerMetadata?.observations).toMatchObject([{ toolCallId: checkpoint?.toolCallId, result: 'found:package' }]);
    expect(providerCalls).toBe(0);
  });

  it('uses a structured prior result as Tool arguments and stops when none exists', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 8,
      entryNodeId: 'source',
      maxSteps: 4,
      maxProviderCalls: 1,
      nodes: [
        { id: 'source', kind: 'tool', toolId: 'source', argumentSource: 'fixed', arguments: {} },
        { id: 'destination', kind: 'tool', toolId: 'destination', argumentSource: 'prior_result' },
      ],
      edges: [{ id: 'next', from: 'source', port: 'success', to: 'destination', priority: 0, enabled: true }],
    };
    const used: unknown[] = [];
    const resolveTools = async () => ({
      source: { inputSchema: noArgs, execute: () => ({ query: 'package' }) },
      destination: {
        inputSchema: jsonSchema({ type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }),
        execute: (args: unknown) => {
          used.push(args);
          return 'done';
        },
      },
    });
    await collect(engine.run(input(graph, { resolveTools: resolveTools as any })));
    expect(used).toEqual([{ query: 'package' }]);
    const missing = await collect(engine.run(input({ ...graph, entryNodeId: 'destination' }, { resolveTools: resolveTools as any })));
    expect(missing.result.finishReason).toBe('unavailable_reference');
    expect(missing.result.providerMetadata?.terminal).toMatchObject({ code: 'SYSTEM_ONE_PRIOR_RESULT_UNAVAILABLE' });
    expect(used).toHaveLength(1);
  });

  it('makes zero provider calls for an empty graph', async () => {
    const graph = { ...preset(), entryNodeId: null, nodes: [], edges: [] };
    let requests = 0;
    const { result } = await collect(
      engine.run(
        input(graph, {
          choice: async () => {
            requests += 1;
            return {};
          },
        }),
      ),
    );
    expect(requests).toBe(0);
    expect(result.finishReason).toBe('unconfigured');
  });

  it('evaluates two true Noul routes against one state, then executes effects by edge priority', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 2,
      entryNodeId: 'a',
      maxSteps: 8,
      maxProviderCalls: 4,
      nodes: [
        { id: 'a', kind: 'noul', prompt: 'A?', enabled: true, order: 0, threshold: 0.8 },
        { id: 'b', kind: 'noul', prompt: 'B?', enabled: true, order: 1, threshold: 0.8 },
        { id: 'first', kind: 'tool', toolId: 'first', argumentSource: 'fixed' },
        { id: 'second', kind: 'tool', toolId: 'second', argumentSource: 'fixed' },
      ],
      edges: [
        { id: 'next', from: 'a', port: 'match', to: 'b', priority: 0, enabled: true },
        { id: 'first-effect', from: 'a', port: 'match', to: 'first', priority: 2, enabled: true },
        { id: 'second-effect', from: 'b', port: 'match', to: 'second', priority: 1, enabled: true },
      ],
    };
    const effects: string[] = [];
    const states: unknown[] = [];
    const { result } = await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => ({
            first: {
              inputSchema: noArgs,
              execute: () => {
                effects.push('first');
                return 'first';
              },
            },
            second: {
              inputSchema: noArgs,
              execute: () => {
                effects.push('second');
                return 'second';
              },
            },
          }),
          ask: async (request) => {
            states.push(request.state);
            return { answers: { [Object.keys(request.questions)[0]!]: { type: 'noul', noul: 0.9 } } };
          },
        }),
      ),
    );
    expect(effects).toEqual(['second', 'first']);
    expect(states[0]).toEqual(states[1]);
    expect(result.providerMetadata?.graphRevision).toBe(2);

    effects.length = 0;
    states.length = 0;
    const firstPriorityGraph: DecisionGraphV1 = {
      ...graph,
      edges: graph.edges.map((edge) => (edge.id === 'first-effect' ? { ...edge, priority: 0 } : edge)),
    };
    await collect(
      engine.run(
        input(firstPriorityGraph, {
          resolveTools: async () => ({
            first: { inputSchema: noArgs, execute: () => effects.push('first') },
            second: { inputSchema: noArgs, execute: () => effects.push('second') },
          }),
          ask: async (request) => {
            states.push(request.state);
            return { answers: { [Object.keys(request.questions)[0]!]: { type: 'noul', noul: 0.9 } } };
          },
        }),
      ),
    );
    expect(effects).toEqual(['first', 'second']);
    expect(states[0]).toEqual(states[1]);
  });

  it('evaluates sibling questions by configured order before applying effect priority', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 3,
      entryNodeId: 'root',
      maxSteps: 8,
      maxProviderCalls: 4,
      nodes: [
        { id: 'root', kind: 'noul', prompt: 'Root?', enabled: true, order: 0, threshold: 0.8 },
        { id: 'later', kind: 'noul', prompt: 'Later?', enabled: true, order: 2, threshold: 0.8 },
        { id: 'earlier', kind: 'noul', prompt: 'Earlier?', enabled: true, order: 1, threshold: 0.8 },
        { id: 'first', kind: 'tool', toolId: 'first', argumentSource: 'fixed' },
        { id: 'second', kind: 'tool', toolId: 'second', argumentSource: 'fixed' },
      ],
      edges: [
        { id: 'later-question', from: 'root', port: 'match', to: 'later', priority: 0, enabled: true },
        { id: 'earlier-question', from: 'root', port: 'match', to: 'earlier', priority: 1, enabled: true },
        { id: 'first-effect', from: 'later', port: 'match', to: 'first', priority: 0, enabled: true },
        { id: 'second-effect', from: 'earlier', port: 'match', to: 'second', priority: 1, enabled: true },
      ],
    };
    const questions: string[] = [];
    const effects: string[] = [];
    await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => ({
            first: { inputSchema: noArgs, execute: () => effects.push('first') },
            second: { inputSchema: noArgs, execute: () => effects.push('second') },
          }),
          ask: async (request) => {
            const id = Object.keys(request.questions)[0]!;
            questions.push(id);
            return { answers: { [id]: { type: 'noul', noul: 0.9 } } };
          },
        }),
      ),
    );
    expect(questions).toEqual(['root', 'earlier', 'later']);
    expect(effects).toEqual(['first', 'second']);
  });

  it('stops later effects at a terminal route', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 0,
      entryNodeId: 'q',
      maxSteps: 4,
      maxProviderCalls: 2,
      nodes: [
        { id: 'q', kind: 'noul', prompt: 'Stop?', enabled: true, order: 0, threshold: 0.8 },
        { id: 'done', kind: 'terminal', result: 'completed', reason: 'done' },
        { id: 'effect', kind: 'tool', toolId: 'ping', argumentSource: 'fixed' },
      ],
      edges: [
        { id: 'stop', from: 'q', port: 'match', to: 'done', priority: 0, enabled: true },
        { id: 'late', from: 'q', port: 'match', to: 'effect', priority: 1, enabled: true },
      ],
    };
    let effects = 0;
    const { result } = await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => ({
            ping: {
              inputSchema: noArgs,
              execute: () => {
                effects += 1;
                return 'pong';
              },
            },
          }),
          ask: async () => ({ answers: { q: { type: 'noul', noul: 0.9 } } }),
        }),
      ),
    );
    expect(result.text).toBe('done');
    expect(effects).toBe(0);
  });

  it('routes a Score to a terminal outcome', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 0,
      entryNodeId: 'risk',
      maxSteps: 3,
      maxProviderCalls: 1,
      nodes: [
        {
          id: 'risk',
          kind: 'score',
          prompt: 'Risk?',
          enabled: true,
          order: 0,
          legend: [
            { id: 'low', label: 'Low', value: 0 },
            { id: 'high', label: 'High', value: 1 },
          ],
          ranges: [{ id: 'high', minimum: 0.7, maximum: 1 }],
        },
        { id: 'blocked', kind: 'terminal', result: 'blocked', reason: 'High risk' },
      ],
      edges: [{ id: 'risk-high', from: 'risk', port: 'high', to: 'blocked', priority: 0, enabled: true }],
    };
    const { result } = await collect(
      engine.run(input(graph, { ask: async () => ({ answers: { risk: { type: 'score', score: 0.9, probabilities: { 0: 0.1, 1: 0.9 } } } }) })),
    );
    expect(result.finishReason).toBe('blocked');
    expect(result.text).toBe('High risk');
  });

  it('revalidates a selected Tool before the effect', async () => {
    const graph = preset();
    let checks = 0;
    let effects = 0;
    const { result } = await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => {
            checks += 1;
            return checks <= 2
              ? {
                  ping: {
                    inputSchema: noArgs,
                    execute: () => {
                      effects += 1;
                      return 'pong';
                    },
                  },
                }
              : {};
          },
          choice: async (request) => respond(request, 'tool:ping'),
        }),
      ),
    );
    expect(effects).toBe(0);
    expect(result.finishReason).toBe('unavailable_reference');
  });

  it('respects cancellation and the provider-call budget', async () => {
    const cancelled = await collect(engine.run(input(preset(), { signal: AbortSignal.abort() })));
    expect(cancelled.result.finishReason).toBe('cancelled');
    const graph = { ...preset(), maxProviderCalls: 0 };
    const limited = await collect(engine.run(input(graph)));
    expect(limited.result.finishReason).toBe('provider_call_limit');
  });
});
