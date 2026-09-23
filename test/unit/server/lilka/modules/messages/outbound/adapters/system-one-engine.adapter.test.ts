import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { ChoiceRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-choice.codec';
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
