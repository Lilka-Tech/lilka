import { expect, test } from 'bun:test';
import type { LanguageModelV3, LanguageModelV3CallOptions } from '@ai-sdk/provider';
import { stepCountIs, streamText, tool } from 'ai';
import { z } from 'zod';
import { wrapCognitiveMemoryTools } from '@/server/lilka/cognitive-runtime/application/services/cognitive-memory-write-tools';
import { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { emptyFreeModelPool } from '../../../../../fixtures/cognitive-runtime/empty-free-model-pool.fake';

const loop = '11111111-1111-4111-8111-111111111111';
const writer = '22222222-2222-4222-8222-222222222222';
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const draft = { scope: 'user' as const, body: 'Remember the customer prefers concise answers.', confirmed: true };
const inputSchema = z.object({ scope: z.enum(['user', 'project']), body: z.string().min(1), confirmed: z.boolean() }).strict();
function policy(overrides: object = {}) {
  return CognitivePolicySchema.parse({
    version: 1,
    controller: 'generative',
    routes: { loop: { engines: [{ kind: 'model', id: loop }] }, memory_write: { engines: [{ kind: 'model', id: writer }] } },
    ...overrides,
  });
}
function fixture(
  output: unknown = { scope: 'project', body: 'Customer prefers concise answers.', confirmed: false },
  action?: (params: LanguageModelV3CallOptions) => Promise<void>,
) {
  const writes: unknown[] = [];
  const requests: LanguageModelV3CallOptions[] = [];
  const resolved: string[] = [];
  const events: Record<string, unknown>[] = [];
  const writerModel: LanguageModelV3 = {
    specificationVersion: 'v3',
    provider: 'test',
    modelId: writer,
    supportedUrls: {},
    doGenerate: async (params) => {
      requests.push(params);
      await action?.(params);
      return { content: [{ type: 'text', text: JSON.stringify(output) }], usage, warnings: [], finishReason: { unified: 'stop', raw: undefined } };
    },
    doStream: async () => {
      throw new Error('Writer must generate validated arguments, not execute tools');
    },
  };
  const router = new CognitiveModelRouterService(
    { findOne: async ({ where }: { where: { id: string } }) => ({ id: where.id, name: where.id, provider: { name: 'test' } }) } as never,
    {
      getModelInstanceAsync: async ({ name }: { name: string }) => {
        resolved.push(name);
        return writerModel;
      },
    } as never,
    emptyFreeModelPool as never,
    {
      recordCognitiveOperation: async (event: Record<string, unknown>) => {
        events.push(event);
      },
    } as never,
  );
  const tools = {
    write_operational_memory: tool({
      description: 'Persist a scoped memory.',
      inputSchema,
      execute: async (args) => {
        writes.push(args);
        return { saved: args.body };
      },
    }),
  };
  return { tools, router, writes, requests, resolved, events };
}
const options = { toolCallId: 'write-call', messages: [] };

test('CRU-18 original SDK tool loop invokes only its configured writer before persisting pinned arguments', async () => {
  const f = fixture();
  const authored: unknown[] = [];
  const tools = wrapCognitiveMemoryTools({
    tools: f.tools,
    policy: policy(),
    models: f.router,
    onArgumentsAuthored: (event) => {
      authored.push(event);
    },
  });
  let calls = 0;
  const controller: LanguageModelV3 = {
    specificationVersion: 'v3',
    provider: 'test',
    modelId: loop,
    supportedUrls: {},
    doGenerate: async () => {
      throw new Error('Expected streaming');
    },
    doStream: async () => ({
      stream: new ReadableStream({
        start(c) {
          c.enqueue({ type: 'stream-start', warnings: [] });
          if (calls++ === 0) c.enqueue({ type: 'tool-call', toolCallId: 'memory', toolName: 'write_operational_memory', input: JSON.stringify(draft) });
          c.enqueue({ type: 'finish', usage, finishReason: { unified: calls === 1 ? 'tool-calls' : 'stop', raw: undefined } });
          c.close();
        },
      }),
    }),
  };
  const stream = streamText({ model: controller, tools, prompt: 'Persist my preference.', stopWhen: stepCountIs(3), maxRetries: 0 });
  const parts = [];
  for await (const part of stream.fullStream) parts.push(part);
  expect(parts.filter((part) => part.type === 'tool-error')).toEqual([]);
  expect(f.writes).toEqual([{ scope: 'user', body: 'Customer prefers concise answers.', confirmed: true }]);
  expect(f.resolved).toEqual([writer]);
  expect(f.events.map((event) => [event.operation, event.outcome])).toEqual([
    ['memory_write', 'requested'],
    ['memory_write', 'completed'],
  ]);
  const writerPrompt = f.requests[0].prompt.find((message) => message.role === 'user');
  expect(JSON.stringify(writerPrompt)).toContain('\\"const\\":\\"user\\"');
  expect(f.requests[0].responseFormat).toBeUndefined();
  expect(f.requests[0].temperature).toBe(0);
  expect(authored).toEqual([{ toolName: 'write_operational_memory', toolCallId: 'memory', input: f.writes[0] }]);
});

test('legacy and absent writer routes preserve the exact tool object and do not resolve a model', () => {
  const f = fixture();
  expect(wrapCognitiveMemoryTools({ tools: f.tools, policy: null, models: f.router })).toBe(f.tools);
  expect(wrapCognitiveMemoryTools({ tools: f.tools, policy: policy({ routes: {} }), models: f.router })).toBe(f.tools);
  expect(f.resolved).toEqual([]);
});

test('closed-only mutation bypasses generation, disabled writes remain blocked, empty routes never fall back', async () => {
  const f = fixture();
  const closed = { delete_memory: tool({ inputSchema: z.object({ id: z.literal('selected-record') }), execute: async (args) => args }) };
  const tools = wrapCognitiveMemoryTools({ tools: closed, policy: policy(), models: f.router });
  expect(await tools.delete_memory.execute!({ id: 'selected-record' }, options)).toEqual({ id: 'selected-record' });
  const disabled = wrapCognitiveMemoryTools({ tools: f.tools, policy: policy({ memory: { writeMode: 'disabled' } }), models: f.router });
  await expect(disabled.write_operational_memory.execute!(draft, options)).rejects.toThrow('memory_write_disabled');
  const empty = wrapCognitiveMemoryTools({ tools: f.tools, policy: policy({ routes: { memory_write: { engines: [] } } }), models: f.router });
  await expect(empty.write_operational_memory.execute!(draft, options)).rejects.toThrow('operation_disabled');
  expect(f.resolved).toEqual([]);
  expect(f.writes).toEqual([]);
});

test('invalid authored arguments and untrusted draft schemas cause no tool side effect', async () => {
  const f = fixture({ scope: 'user', body: 42, confirmed: true });
  const tools = wrapCognitiveMemoryTools({ tools: f.tools, policy: policy(), models: f.router });
  await expect(tools.write_operational_memory.execute!(draft, options)).rejects.toThrow();
  await expect(tools.write_operational_memory.execute!({ ...draft, scope: 'another-user' }, options)).rejects.toThrow('invalid_tool_intent');
  expect(f.writes).toEqual([]);
  expect(f.resolved).toEqual([writer]);
});

test('writer cancellation is terminal before the authorized executor is called', async () => {
  const abort = new AbortController();
  const f = fixture(draft, async () => {
    abort.abort(new Error('stop memory write'));
  });
  const tools = wrapCognitiveMemoryTools({ tools: f.tools, policy: policy(), models: f.router });
  await expect(tools.write_operational_memory.execute!(draft, { ...options, abortSignal: abort.signal })).rejects.toThrow('stop memory write');
  expect(f.writes).toEqual([]);
  expect(f.resolved).toEqual([writer]);
});

test('an unavailable memory writer cannot invoke the loop engine as implicit fallback', async () => {
  const f = fixture(draft, async () => {
    throw new Error('writer unavailable');
  });
  const tools = wrapCognitiveMemoryTools({ tools: f.tools, policy: policy(), models: f.router });
  await expect(tools.write_operational_memory.execute!(draft, options)).rejects.toThrow('writer unavailable');
  expect(f.resolved).toEqual([writer]);
  expect(f.writes).toEqual([]);
});

test('a tool removed while its writer runs cannot execute a stale capability', async () => {
  const f = fixture(draft, async () => {
    delete (f.tools as Record<string, unknown>).write_operational_memory;
  });
  const tools = wrapCognitiveMemoryTools({ tools: f.tools, policy: policy(), models: f.router });
  await expect(tools.write_operational_memory.execute!(draft, options)).rejects.toThrow('tool_unavailable');
  expect(f.writes).toEqual([]);
});

test('writer cannot invent an optional closed value omitted by the controller', async () => {
  const f = fixture({ body: 'Authored', destructive: true });
  const tools = wrapCognitiveMemoryTools({
    policy: policy(),
    models: f.router,
    tools: {
      update_memory: tool({ inputSchema: z.object({ body: z.string(), destructive: z.boolean().optional() }), execute: async (input) => input }),
    },
  });
  expect(await tools.update_memory.execute!({ body: 'Intent' }, options)).toEqual({ body: 'Authored' });
});

test('fresh authorized capability lookup blocks a revocation without mutating the original tool collection', async () => {
  let available = true;
  const f = fixture(draft, async () => {
    available = false;
  });
  const tools = wrapCognitiveMemoryTools({
    tools: f.tools,
    policy: policy(),
    models: f.router,
    getCurrentTool: () => (available ? f.tools.write_operational_memory : undefined),
  });
  await expect(tools.write_operational_memory.execute!(draft, options)).rejects.toThrow('tool_unavailable');
  expect(f.writes).toEqual([]);
});

test('fresh capability reconstruction with the same schema executes its current authorized executor', async () => {
  const f = fixture();
  const currentWrites: unknown[] = [];
  const tools = wrapCognitiveMemoryTools({
    tools: f.tools,
    policy: policy(),
    models: f.router,
    getCurrentTool: () =>
      tool({
        inputSchema,
        execute: async (input) => {
          currentWrites.push(input);
          return 'current executor';
        },
      }),
  });
  expect(await tools.write_operational_memory.execute!(draft, options)).toBe('current executor');
  expect(currentWrites).toEqual([{ scope: 'user', body: 'Customer prefers concise answers.', confirmed: true }]);
  expect(f.writes).toEqual([]);
});

test('closed controllers retain original argument routing instead of authoring a second time', () => {
  const f = fixture();
  expect(wrapCognitiveMemoryTools({ tools: f.tools, policy: policy({ controller: 'closed' }), models: f.router })).toBe(f.tools);
  expect(f.resolved).toEqual([]);
});

test('CRU-18 production memory writers cannot invent or replace runtime evidence IDs', async () => {
  for (const name of ['write_operational_memory', 'write_investigative_memory']) {
    for (const sourceIds of [undefined, ['allowed-history-record']] as const) {
      const f = fixture({ body: 'Authored fact', sourceIds: ['invented-evidence'] });
      const writes: unknown[] = [];
      const tools = wrapCognitiveMemoryTools({
        policy: policy(),
        models: f.router,
        tools: {
          [name]: tool({
            inputSchema: z.object({ body: z.string(), sourceIds: z.array(z.string()).min(1).optional() }).strict(),
            execute: async (input) => {
              writes.push(input);
              return input;
            },
          }),
        },
      });
      const intent = { body: 'Fact to preserve', ...(sourceIds ? { sourceIds: [...sourceIds] } : {}) };
      await tools[name].execute!(intent, options);
      expect(writes).toEqual([{ body: 'Authored fact', ...(sourceIds ? { sourceIds: [...sourceIds] } : {}) }]);
      const prompt = JSON.stringify(f.requests[0].prompt);
      expect(prompt).toContain(sourceIds ? 'allowed-history-record' : '\\"sourceIds\\":false');
      expect(f.resolved).toEqual([writer]);
    }
  }
});

test('invalid evidence in the requested mutation is still rejected before writer inference', async () => {
  const f = fixture({ body: 'Authored', sourceIds: ['valid-looking'] });
  const tools = wrapCognitiveMemoryTools({
    policy: policy(),
    models: f.router,
    tools: {
      write_operational_memory: tool({
        inputSchema: z.object({ body: z.string(), sourceIds: z.array(z.string()).min(1).optional() }),
        execute: async () => 'unreachable',
      }),
    },
  });
  await expect(tools.write_operational_memory.execute!({ body: 'Intent', sourceIds: [] }, options)).rejects.toThrow('invalid_tool_intent');
  expect(f.resolved).toEqual([]);
});
