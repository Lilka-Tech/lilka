import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { ChoiceRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-choice.codec';

const drain = async (stream: ReturnType<SystemOneEngineAdapter['run']>) => {
  const chunks = [];
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value);
    next = await stream.next();
  }
  return { result: next.value, chunks };
};
describe('Shipped System 1 Action Surface preset', () => {
  it('selects a bounded materialized enum action without a separate argument decision', async () => {
    const requests: ChoiceRequest[] = [];
    const effects: unknown[] = [];
    const { result } = await drain(
      new SystemOneEngineAdapter().run({
        model: 'jev',
        graph: createSystemOneGraphPreset(),
        userMessages: ['Weather Recife'],
        defaultResponses: [],
        actionSurfaceConfig: { enabledProviders: ['tools'] },
        resolveTools: async () => ({
          weather: {
            description: 'Weather city',
            inputSchema: jsonSchema({ type: 'object', properties: { city: { type: 'string', enum: ['Lisbon', 'Recife'] } }, required: ['city'] }),
            execute: (args) => {
              effects.push(args);
              return 'sunny';
            },
          },
        }),
        choice: async (request) => {
          requests.push(request);
          return {
            answers: {
              next_action: {
                type: 'choice',
                choice:
                  requests.length === 1
                    ? 'tools:search'
                    : requests.length === 2
                      ? 'tools:execute:weather:1'
                      : Object.keys(request.questions.next_action!.criteria).find((id) => id.startsWith('result:'))!,
              },
            },
          };
        },
      }),
    );
    expect(requests).toHaveLength(3);
    expect(requests.map((request) => Object.keys(request.questions))).toEqual([['next_action'], ['next_action'], ['next_action']]);
    expect(effects).toEqual([{ city: 'Recife' }]);
    expect(result.text).toBe('sunny');
  });
  it('delivers an exact default without discovering or executing any capability', async () => {
    const { result } = await drain(
      new SystemOneEngineAdapter().run({
        model: 'jev',
        graph: createSystemOneGraphPreset(),
        userMessages: ['Help'],
        defaultResponses: [{ id: 'ready', label: 'Ready', text: 'Exact default' }],
        resolveTools: async () => ({}),
        choice: async () => ({ answers: { next_action: { type: 'choice', choice: 'default:ready' } } }),
      }),
    );
    expect(result.text).toBe('Exact default');
  });
  it('retries discovery after execution errors, retaining the error observation', async () => {
    let calls = 0;
    const { result, chunks } = await drain(
      new SystemOneEngineAdapter().run({
        model: 'jev',
        graph: createSystemOneGraphPreset(),
        userMessages: ['Status'],
        defaultResponses: [],
        actionSurfaceConfig: { enabledProviders: ['tools'] },
        resolveTools: async () => ({
          status: {
            inputSchema: jsonSchema({ type: 'object', properties: {} }),
            execute: () => {
              throw new Error('service offline');
            },
          },
        }),
        choice: async () => ({ answers: { next_action: { type: 'choice', choice: ['tools:search', 'tools:execute:status', 'blocked'][calls++] } } }),
      }),
    );
    expect(result.finishReason).toBe('blocked');
    expect(chunks.some((chunk) => chunk.type === 'tool-error' && chunk.error === 'service offline')).toBe(true);
    expect(calls).toBe(3);
  });
  it('respects provider-call limits without a freely generated tool call', async () => {
    const graph = createSystemOneGraphPreset();
    graph.maxProviderCalls = 1;
    const { result } = await drain(
      new SystemOneEngineAdapter().run({
        model: 'jev',
        graph,
        userMessages: ['Status'],
        defaultResponses: [],
        resolveTools: async () => ({ status: { inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: () => 'ok' } }),
        choice: async () => ({ answers: { next_action: { type: 'choice', choice: 'tools:search' } } }),
      }),
    );
    expect(result.finishReason).toBe('provider_call_limit');
  });
});
