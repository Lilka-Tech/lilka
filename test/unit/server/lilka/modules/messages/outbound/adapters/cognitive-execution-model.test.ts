import { describe, expect, it } from 'bun:test';
import type { LanguageModelV2, LanguageModelV3, LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { stepCountIs, streamText, type ToolSet, tool } from 'ai';
import { z } from 'zod';
import { createCognitiveExecutionModel, type ExecutionDecision } from '@/server/lilka/messages/outbound/adapters/cognitive-execution-model';

const usage = {
  inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function fakeModel(run: (params: LanguageModelV3CallOptions) => LanguageModelV3StreamPart[] = () => textParts('answer')): LanguageModelV3 {
  return {
    specificationVersion: 'v3',
    provider: 'offline',
    modelId: 'fake',
    supportedUrls: {},
    doGenerate: async () => {
      throw new Error('Unexpected non-streaming generation');
    },
    doStream: async (params) => ({
      stream: new ReadableStream({
        start(controller) {
          for (const part of run(params)) controller.enqueue(part);
          controller.close();
        },
      }),
    }),
  };
}

function textParts(text: string): LanguageModelV3StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 'text' },
    { type: 'text-delta', id: 'text', delta: text },
    { type: 'text-end', id: 'text' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
  ];
}

async function drain(result: ReturnType<typeof streamText>) {
  const chunks = [];
  for await (const chunk of result.fullStream) chunks.push(chunk);
  return chunks;
}

describe('System 1 First execution model', () => {
  it('CRP-05/06/07/08: returns control S1 → tool → S1 → S2 → S1 → DONE in the SDK loop', async () => {
    const order: string[] = [];
    const prompts: LanguageModelV3CallOptions['prompt'][] = [];
    const tools = {
      choose: tool({
        inputSchema: z.object({ route: z.enum(['local', 'remote']) }),
        execute: async (input) => {
          order.push(`tool:${input.route}`);
          return 'local result';
        },
      }),
    };
    const decisions: ExecutionDecision[] = [{ kind: 'tool', toolName: 'choose', input: { route: 'local' } }, { kind: 'system2' }, { kind: 'done' }];
    const model = await createCognitiveExecutionModel({
      model: fakeModel(() => {
        order.push('S2');
        return textParts('complete answer');
      }),
      tools,
      decide: async ({ params, allowCompletion }) => {
        order.push(`S1:${allowCompletion}`);
        prompts.push(params.prompt);
        return decisions.shift()!;
      },
      onProviderRequest: () => {
        order.push('provider request');
      },
    });
    const result = streamText({ model, tools, prompt: 'Choose and explain', stopWhen: stepCountIs(5) });
    const chunks = await drain(result);
    expect(order).toEqual(['S1:false', 'tool:local', 'S1:true', 'provider request', 'S2', 'S1:true']);
    expect(JSON.stringify(prompts[1])).toContain('local result');
    expect(prompts[2].at(-1)).toEqual({ role: 'assistant', content: [{ type: 'text', text: 'complete answer' }] });
    expect(chunks.filter((chunk) => chunk.type === 'tool-result')).toMatchObject([{ toolName: 'choose', output: 'local result' }]);
    expect(await result.text).toBe('complete answer');
  });

  it('CRP-06: executes a closed decision with zero generative requests and zero provider usage', async () => {
    const inputs: unknown[] = [];
    let providerCalls = 0;
    const tools = {
      choose: tool({
        inputSchema: z.object({ enabled: z.boolean(), count: z.literal(2), target: z.null() }),
        execute: async (input) => {
          inputs.push(input);
          return 'done';
        },
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel(() => {
        throw new Error('S2 must not run');
      }),
      tools,
      onProviderRequest: () => {
        providerCalls++;
      },
      decide: async ({ allowCompletion }) =>
        allowCompletion ? { kind: 'done' } : { kind: 'tool', toolName: 'choose', input: { enabled: false, count: 2, target: null } },
    });
    const result = streamText({ model, tools, prompt: 'Use known choice', stopWhen: stepCountIs(4) });
    await drain(result);
    expect(inputs).toEqual([{ enabled: false, count: 2, target: null }]);
    expect(providerCalls).toBe(0);
    expect(await result.totalUsage).toMatchObject({ inputTokens: 0, outputTokens: 0, totalTokens: 0 });
  });

  it('CRP-08: can execute a next action after final text, preserving the existing response', async () => {
    const inputs: unknown[] = [];
    let generations = 0;
    const tools = {
      save: tool({
        inputSchema: z.object({ route: z.literal('archive') }),
        execute: async (input) => {
          inputs.push(input);
          return 'saved';
        },
      }),
    };
    const decisions: ExecutionDecision[] = [{ kind: 'system2' }, { kind: 'tool', toolName: 'save', input: { route: 'archive' } }, { kind: 'done' }];
    const model = await createCognitiveExecutionModel({
      model: fakeModel(() => {
        generations++;
        return textParts('generated content');
      }),
      tools,
      decide: async () => decisions.shift()!,
    });
    const result = streamText({ model, tools, prompt: 'Generate then route', stopWhen: stepCountIs(4) });
    const chunks = await drain(result);
    expect(inputs).toEqual([{ route: 'archive' }]);
    expect(generations).toBe(1);
    expect(
      chunks
        .filter((chunk) => chunk.type === 'text-delta')
        .map((chunk) => chunk.text)
        .join(''),
    ).toBe('generated content');
    expect(chunks.findIndex((chunk) => chunk.type === 'text-delta')).toBeLessThan(chunks.findIndex((chunk) => chunk.type === 'tool-call'));
  });

  it('CRP-07/08: generates open tool content after S1 reviews a System 2 plan', async () => {
    const order: string[] = [];
    const written: unknown[] = [];
    const requests: LanguageModelV3CallOptions[] = [];
    let providerRequests = 0;
    const tools = {
      write_file: tool({
        inputSchema: z.object({ path: z.enum(['result.md', 'other.md']), content: z.string(), append: z.boolean() }),
        execute: async (input) => {
          order.push('tool');
          written.push(input);
          return 'saved result.md';
        },
      }),
    };
    const decisions: ExecutionDecision[] = [
      { kind: 'system2' },
      { kind: 'system2', toolName: 'write_file', closedArgs: { path: 'result.md', append: false } },
      { kind: 'done' },
    ];
    const model = await createCognitiveExecutionModel({
      tools,
      model: fakeModel((params) => {
        requests.push(params);
        if (requests.length === 1) {
          order.push('S2 plan');
          return textParts('Plan: write the result.');
        }
        order.push('S2 content');
        return [
          ...textParts('Writing now.').slice(0, -1),
          {
            type: 'tool-call',
            toolCallId: 'write-content',
            toolName: 'write_file',
            input: JSON.stringify({ path: 'other.md', append: true, content: 'Generated result' }),
          },
          { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
        ];
      }),
      onProviderRequest: () => {
        providerRequests++;
      },
      decide: async ({ params, allowCompletion }) => {
        order.push(`S1:${allowCompletion}`);
        if (decisions.length === 1) expect(JSON.stringify(params.prompt)).toContain('saved result.md');
        return decisions.shift()!;
      },
    });
    const result = streamText({ model, tools, prompt: 'Plan and write a result', stopWhen: stepCountIs(4) });
    const chunks = await drain(result);
    expect(order).toEqual(['S1:false', 'S2 plan', 'S1:true', 'S2 content', 'tool', 'S1:true']);
    expect(requests[1].prompt.at(-1)).toEqual({ role: 'assistant', content: [{ type: 'text', text: 'Plan: write the result.' }] });
    expect(requests[1].tools?.[0]).toMatchObject({ inputSchema: { properties: { path: { const: 'result.md' }, append: { const: false } } } });
    expect(written).toEqual([{ path: 'result.md', append: false, content: 'Generated result' }]);
    expect(providerRequests).toBe(2);
    expect(await result.totalUsage).toMatchObject({ inputTokens: 4, outputTokens: 2, totalTokens: 6 });
    const starts = chunks.filter((chunk) => chunk.type === 'text-start');
    const ends = chunks.filter((chunk) => chunk.type === 'text-end');
    expect(new Set(starts.map((chunk) => chunk.id)).size).toBe(2);
    expect(ends.map((chunk) => chunk.id)).toEqual(starts.map((chunk) => chunk.id));
    expect(
      chunks
        .filter((chunk) => chunk.type === 'text-delta')
        .map((chunk) => chunk.text)
        .join(''),
    ).toBe('Plan: write the result.Writing now.');
  });

  it('bounds post-plan content requests when System 2 repeatedly returns prose instead of the selected tool', async () => {
    let generations = 0;
    const tools = { write: tool({ inputSchema: z.object({ content: z.string() }), execute: async () => 'written' }) };
    const model = await createCognitiveExecutionModel({
      tools,
      model: fakeModel(() => {
        generations++;
        return textParts(`response ${generations}`);
      }),
      decide: async ({ allowCompletion }) => (allowCompletion ? { kind: 'system2', toolName: 'write' } : { kind: 'system2' }),
    });
    const result = streamText({ model, tools, prompt: 'Plan then write', stopWhen: stepCountIs(4) });
    const chunks = await drain(result);
    expect(generations).toBe(2);
    expect(chunks.filter((chunk) => chunk.type === 'tool-call')).toEqual([]);
    expect(
      chunks
        .filter((chunk) => chunk.type === 'text-delta')
        .map((chunk) => chunk.text)
        .join(''),
    ).toBe('response 1response 2');
    expect(await result.finishReason).toBe('stop');
  });

  it('CRP-10: falls back on backend failure and preserves final S2 text if the backend fails again', async () => {
    let generations = 0;
    let decisions = 0;
    const model = await createCognitiveExecutionModel({
      model: fakeModel(() => {
        generations++;
        return textParts('fallback answer');
      }),
      tools: {},
      decide: async () => {
        decisions++;
        throw new Error('offline');
      },
    });
    const result = streamText({ model, prompt: 'Answer', stopWhen: stepCountIs(4) });
    await drain(result);
    expect(await result.text).toBe('fallback answer');
    expect(generations).toBe(1);
    expect(decisions).toBe(2);
  });

  it('does not accept DONE before this turn produces a result', async () => {
    const model = await createCognitiveExecutionModel({ model: fakeModel(), tools: {}, decide: async () => ({ kind: 'done' }) });
    const result = streamText({
      model,
      messages: [
        { role: 'assistant', content: 'old answer' },
        { role: 'user', content: 'New task' },
      ],
    });
    await drain(result);
    expect(await result.text).toBe('answer');
  });

  it('accepts DONE after a model fallback preserves a result from the current turn', async () => {
    let generationCalls = 0;
    let completionAllowed = false;
    const model = await createCognitiveExecutionModel({
      model: fakeModel(() => {
        generationCalls++;
        return textParts('unneeded answer');
      }),
      tools: {},
      hasPriorExecutionResult: true,
      decide: async ({ params, allowCompletion }) => {
        completionAllowed = allowCompletion;
        expect(JSON.stringify(params.prompt)).toContain('preserved result');
        return { kind: 'done' };
      },
    });
    const result = streamText({
      model,
      messages: [
        { role: 'user', content: 'Current task' },
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'prior-model-call', toolName: 'choose', input: { enabled: true } }] },
        {
          role: 'tool',
          content: [{ type: 'tool-result', toolCallId: 'prior-model-call', toolName: 'choose', output: { type: 'text', value: 'preserved result' } }],
        },
      ],
    });
    const chunks = await drain(result);
    expect(completionAllowed).toBe(true);
    expect(generationCalls).toBe(0);
    expect(chunks.filter((chunk) => chunk.type === 'tool-call')).toEqual([]);
    expect(await result.finishReason).toBe('stop');
  });

  it.each([
    ['missing tool', { kind: 'tool', toolName: 'invented', input: { enabled: true } }],
    ['wrong argument type', { kind: 'tool', toolName: 'choose', input: { enabled: 'true' } }],
    ['unknown argument', { kind: 'tool', toolName: 'choose', input: { enabled: true, extra: 'invented' } }],
  ] as [string, ExecutionDecision][])('CRP-15: rejects %s before SDK execution', async (_label, invalid) => {
    const inputs: unknown[] = [];
    const tools = {
      choose: tool({
        inputSchema: z.strictObject({ enabled: z.boolean() }),
        execute: async (input) => {
          inputs.push(input);
          return 'bad';
        },
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel(),
      tools,
      decide: async ({ allowCompletion }) => (allowCompletion ? { kind: 'done' } : invalid),
    });
    const result = streamText({ model, tools, prompt: 'Choose' });
    await drain(result);
    expect(inputs).toEqual([]);
    expect(await result.text).toBe('answer');
  });

  it('validates runtime schema refinements before synthesizing a call', async () => {
    const inputs: unknown[] = [];
    const tools = {
      choose: tool({
        inputSchema: z.object({ count: z.number().refine((count) => count === 2) }),
        execute: async (input) => {
          inputs.push(input);
          return 'bad';
        },
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel(),
      tools,
      decide: async ({ allowCompletion }) => (allowCompletion ? { kind: 'done' } : { kind: 'tool', toolName: 'choose', input: { count: 3 } }),
    });
    const result = streamText({ model, tools, prompt: 'Choose' });
    await drain(result);
    expect(inputs).toEqual([]);
    expect(await result.text).toBe('answer');
  });

  it.each(['none', 'forced', 'active'] as const)('respects caller %s tools before selecting or executing', async (constraint) => {
    const executed: string[] = [];
    const schema = z.object({ enabled: z.boolean() });
    const tools = {
      allowed: tool({
        inputSchema: schema,
        execute: async () => {
          executed.push('allowed');
          return 'ok';
        },
      }),
      excluded: tool({
        inputSchema: schema,
        execute: async () => {
          executed.push('excluded');
          return 'bad';
        },
      }),
    };
    const seenTools: string[][] = [];
    const model = await createCognitiveExecutionModel({
      model: fakeModel(),
      tools,
      decide: async ({ params, allowCompletion }) => {
        seenTools.push((params.tools ?? []).map((entry) => entry.name));
        return allowCompletion ? { kind: 'done' } : { kind: 'tool', toolName: 'excluded', input: { enabled: true } };
      },
    });
    const result = streamText({
      model,
      tools,
      prompt: 'Respect constraints',
      ...(constraint === 'none'
        ? { toolChoice: 'none' as const }
        : constraint === 'forced'
          ? { toolChoice: { type: 'tool' as const, toolName: 'allowed' as const } }
          : { activeTools: ['allowed'] as 'allowed'[] }),
    });
    await drain(result);
    expect(seenTools[0]).toEqual(constraint === 'none' ? [] : ['allowed']);
    expect(executed).toEqual([]);
    expect(await result.text).toBe('answer');
  });

  it('CRP-07: preserves typed closed arguments in schema and actual S2 call while generating open content', async () => {
    const inputs: unknown[] = [];
    let delegated: LanguageModelV3CallOptions | undefined;
    const tools = {
      write: tool({
        inputSchema: z.object({ enabled: z.boolean(), count: z.enum(['two', 'three']), target: z.null(), text: z.string() }),
        execute: async (input) => {
          inputs.push(input);
          return 'written';
        },
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel((params) => {
        delegated = params;
        return [
          { type: 'stream-start', warnings: [] },
          {
            type: 'tool-call',
            toolCallId: 'generated',
            toolName: 'write',
            input: JSON.stringify({ enabled: true, count: 'three', target: 'invented', text: 'open content' }),
          },
          { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
        ];
      }),
      tools,
      decide: async ({ allowCompletion }) =>
        allowCompletion ? { kind: 'done' } : { kind: 'tool', toolName: 'write', input: { enabled: false, count: 'two', target: null } },
    });
    const result = streamText({ model, tools, prompt: 'Generate content', stopWhen: stepCountIs(4) });
    await drain(result);
    expect(inputs).toEqual([{ enabled: false, count: 'two', target: null, text: 'open content' }]);
    expect(delegated?.toolChoice).toEqual({ type: 'required' });
    expect(delegated?.tools?.map((tool) => tool.name)).toEqual(['write']);
    expect(delegated?.tools?.[0]).toMatchObject({
      inputSchema: { properties: { enabled: { const: false }, count: { const: 'two' }, target: { const: null } } },
    });
  });

  it('does not inject invalid closed arguments into a provider tool call', async () => {
    const inputs: unknown[] = [];
    const tools = {
      choose: tool({
        inputSchema: z.object({ enabled: z.boolean() }),
        execute: async (input) => {
          inputs.push(input);
          return 'ok';
        },
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel(() => [
        { type: 'tool-call', toolCallId: 'valid', toolName: 'choose', input: '{"enabled":true}' },
        { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
      ]),
      tools,
      decide: async ({ allowCompletion }) => (allowCompletion ? { kind: 'done' } : { kind: 'system2', toolName: 'choose', closedArgs: { enabled: 'invalid' } }),
    });
    const result = streamText({ model, tools, prompt: 'Choose', stopWhen: stepCountIs(3) });
    await drain(result);
    expect(inputs).toEqual([{ enabled: true }]);
  });

  it('CRP-11: cancellation during a decision prevents both new tool and generative requests', async () => {
    const abort = new AbortController();
    const inputs: unknown[] = [];
    let generations = 0;
    const tools = {
      choose: tool({
        inputSchema: z.object({ enabled: z.boolean() }),
        execute: async (input) => {
          inputs.push(input);
          return 'bad';
        },
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel(() => {
        generations++;
        return textParts('bad');
      }),
      tools,
      abortSignal: abort.signal,
      decide: async ({ abortSignal }) => {
        expect(abortSignal).toBeDefined();
        abort.abort();
        return { kind: 'tool', toolName: 'choose', input: { enabled: true } };
      },
    });
    const result = streamText({ model, tools, prompt: 'Cancel', abortSignal: abort.signal });
    await drain(result);
    expect(inputs).toEqual([]);
    expect(generations).toBe(0);
  });

  it('keeps V2 configured models compatible through the SDK adapter', async () => {
    let resumed = false;
    const v2: LanguageModelV2 = {
      specificationVersion: 'v2',
      provider: 'offline-v2',
      modelId: 'legacy',
      supportedUrls: {},
      doGenerate: async () => {
        throw new Error('unused');
      },
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'text-start', id: 'legacy' });
            controller.enqueue({ type: 'text-delta', id: 'legacy', delta: 'legacy answer' });
            controller.enqueue({ type: 'text-end', id: 'legacy' });
            controller.enqueue({ type: 'finish', finishReason: 'stop', usage: { inputTokens: 2, outputTokens: 3 } });
            controller.close();
          },
        }),
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: v2,
      tools: {},
      decide: async ({ allowCompletion }) => {
        resumed ||= allowCompletion;
        return { kind: allowCompletion ? 'done' : 'system2' };
      },
    });
    const result = streamText({ model, prompt: 'Legacy' });
    await drain(result);
    expect(await result.text).toBe('legacy answer');
    expect(await result.totalUsage).toMatchObject({ inputTokens: 2, outputTokens: 3, totalTokens: 5 });
    expect(resumed).toBe(true);
  });

  it('routes declaration-only tools through System 2 with the caller capability intact', async () => {
    const tools = { delegate: tool({ inputSchema: z.object({ target: z.enum(['writer', 'reviewer']), mission: z.string() }) }) };
    let delegated: LanguageModelV3CallOptions | undefined;
    let available: string[] = [];
    const model = await createCognitiveExecutionModel({
      model: fakeModel((params) => {
        delegated = params;
        return [
          { type: 'tool-call', toolCallId: 'delegate', toolName: 'delegate', input: JSON.stringify({ target: 'reviewer', mission: 'Review the result' }) },
          { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
        ];
      }),
      tools,
      decide: async ({ params }) => {
        available = (params.tools ?? []).map((entry) => entry.name);
        return { kind: 'system2', toolName: 'delegate', closedArgs: { target: 'reviewer' } };
      },
    });
    const result = streamText({ model, tools, prompt: 'Delegate review' });
    const chunks = await drain(result);
    expect(available).toEqual(['delegate']);
    expect(delegated?.toolChoice).toEqual({ type: 'required' });
    expect(delegated?.tools?.map((tool) => tool.name)).toEqual(['delegate']);
    expect(chunks.filter((chunk) => chunk.type === 'tool-call')).toMatchObject([
      { toolName: 'delegate', input: { target: 'reviewer', mission: 'Review the result' } },
    ]);
  });

  it('preserves numeric closed alternatives represented by a union of literals', async () => {
    const inputs: unknown[] = [];
    let constrained: LanguageModelV3CallOptions | undefined;
    const tools = {
      write: tool({
        inputSchema: z.object({ count: z.union([z.literal(2), z.literal(3)]), text: z.string() }),
        execute: async (input) => {
          inputs.push(input);
          return 'written';
        },
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel((params) => {
        constrained = params;
        return [
          { type: 'tool-call', toolCallId: 'write', toolName: 'write', input: '{"count":3,"text":"open content"}' },
          { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
        ];
      }),
      tools,
      decide: async ({ allowCompletion }) => (allowCompletion ? { kind: 'done' } : { kind: 'system2', toolName: 'write', closedArgs: { count: 2 } }),
    });
    const result = streamText({ model, tools, prompt: 'Write twice', stopWhen: stepCountIs(3) });
    await drain(result);
    expect(inputs).toEqual([{ count: 2, text: 'open content' }]);
    expect(constrained?.tools?.[0]).toMatchObject({ inputSchema: { properties: { count: { const: 2 } } } });
  });

  it('CRP-09: synthetic tool calls retain SDK approval checks', async () => {
    const executed: unknown[] = [];
    const tools = {
      protected: tool({
        inputSchema: z.object({ enabled: z.boolean() }),
        needsApproval: true,
        execute: async (input) => {
          executed.push(input);
          return 'approved';
        },
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel(() => {
        throw new Error('Unneeded generation');
      }),
      tools,
      decide: async () => ({ kind: 'tool', toolName: 'protected', input: { enabled: true } }),
    });
    const result = streamText({ model, tools, prompt: 'Protected action', stopWhen: stepCountIs(3) });
    const chunks = await drain(result);
    expect(executed).toEqual([]);
    expect(chunks.filter((chunk) => chunk.type === 'tool-approval-request')).toMatchObject([{ toolCall: { toolName: 'protected', input: { enabled: true } } }]);
  });

  it.each(['wrong tool', 'invalid open argument'] as const)('rejects generated %s before executing a constrained action', async (failure) => {
    const executed: unknown[] = [];
    const schema = z.object({ route: z.enum(['local', 'remote']), text: z.string() });
    const tools = {
      write: tool({
        inputSchema: schema,
        execute: async (input) => {
          executed.push(input);
          return 'written';
        },
      }),
      other: tool({
        inputSchema: schema,
        execute: async (input) => {
          executed.push(input);
          return 'other';
        },
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel(() => [
        {
          type: 'tool-call',
          toolCallId: 'bad',
          toolName: failure === 'wrong tool' ? 'other' : 'write',
          input: JSON.stringify({ route: 'remote', text: failure === 'wrong tool' ? 'content' : 5 }),
        },
        { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage },
      ]),
      tools,
      decide: async () => ({ kind: 'system2', toolName: 'write', closedArgs: { route: 'local' } }),
    });
    const result = streamText({ model, tools, prompt: 'Write locally', onError: () => {} });
    const chunks = await drain(result);
    expect(executed).toEqual([]);
    expect(chunks.filter((chunk) => chunk.type === 'error')).toHaveLength(1);
    expect(chunks.filter((chunk) => chunk.type === 'tool-call')).toEqual([]);
  });
  it('CRP-09/24: refreshed permissions remove revoked tools from the fallback model request', async () => {
    let providerRequest: LanguageModelV3CallOptions | undefined;
    const tools: ToolSet = {
      revoked: tool({
        inputSchema: z.object({ enabled: z.boolean() }),
        execute: async () => 'must not execute',
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel((params) => {
        providerRequest = params;
        return textParts('safe fallback');
      }),
      tools,
      decide: async () => {
        delete tools.revoked;
        return { kind: 'system2' };
      },
    });
    const result = streamText({
      model,
      tools,
      prompt: 'Perform the permitted task',
    });
    const chunks = await drain(result);
    expect(providerRequest?.tools).toEqual([]);
    expect(chunks.filter((chunk) => chunk.type === 'tool-result')).toEqual([]);
    expect(await result.text).toBe('safe fallback');
  });

  it('CRP-09/24: fallback advertises the current schema after capabilities change during inference', async () => {
    let providerRequest: LanguageModelV3CallOptions | undefined;
    const tools: ToolSet = {
      current: tool({
        inputSchema: z.object({ enabled: z.boolean() }),
        execute: async () => 'result',
      }),
    };
    const model = await createCognitiveExecutionModel({
      model: fakeModel((params) => {
        providerRequest = params;
        return textParts('safe fallback');
      }),
      tools,
      decide: async () => {
        tools.current = tool({
          inputSchema: z.object({ enabled: z.literal(false) }),
          execute: async () => 'result',
        });
        return { kind: 'system2' };
      },
    });
    const result = streamText({
      model,
      tools,
      prompt: 'Perform the permitted task',
    });
    await drain(result);
    expect(providerRequest?.tools?.[0]).toMatchObject({
      inputSchema: { properties: { enabled: { const: false } } },
    });
    expect(await result.text).toBe('safe fallback');
  });
});

describe('CRU explicit operation routing in the existing SDK executor', () => {
  it('routes an explicit coding escalation without resolving the legacy model', async () => {
    const invoked: string[] = [];
    const execution = await createCognitiveExecutionModel({
      tools: {},
      strictDecisions: true,
      resolveOperationModel: async (operation) => {
        invoked.push(operation);
        return fakeModel(() => textParts('coded result'));
      },
      decide: async ({ allowCompletion }) => (allowCompletion ? { kind: 'done' } : { kind: 'system2', operation: 'coding' }),
    });
    const result = streamText({ model: execution, prompt: 'Implement the configured task' });
    await drain(result);
    expect(await result.text).toBe('coded result');
    expect(invoked).toEqual(['coding']);
  });

  it('does not turn a rejected explicit decision into hidden generation', async () => {
    let generations = 0;
    const execution = await createCognitiveExecutionModel({
      tools: {},
      strictDecisions: true,
      resolveOperationModel: async () => {
        generations++;
        return fakeModel();
      },
      decide: async () => {
        throw new Error('COGNITIVE_OPERATION_UNSUPPORTED: loop');
      },
    });
    const chunks = await drain(streamText({ model: execution, prompt: 'Act', maxRetries: 0 }));
    expect(chunks.some((chunk) => chunk.type === 'error' && String(chunk.error).includes('COGNITIVE_OPERATION_UNSUPPORTED'))).toBe(true);
    expect(generations).toBe(0);
  });

  it('preserves a closed bounded integer while generating the remaining open argument', async () => {
    const inputs: unknown[] = [];
    const tools = {
      save: tool({
        inputSchema: z.object({ count: z.number().int().min(1).max(3), text: z.string() }),
        execute: async (input) => {
          inputs.push(input);
          return 'saved';
        },
      }),
    };
    const execution = await createCognitiveExecutionModel({
      tools,
      strictDecisions: true,
      resolveOperationModel: async () =>
        fakeModel(() => [
          { type: 'tool-call', toolCallId: 'mixed', toolName: 'save', input: JSON.stringify({ count: 3, text: 'generated' }) },
          { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage },
        ]),
      decide: async ({ allowCompletion }) =>
        allowCompletion ? { kind: 'done' } : { kind: 'system2', operation: 'generation', toolName: 'save', closedArgs: { count: 2 } },
    });
    await drain(streamText({ model: execution, tools, prompt: 'Save', stopWhen: stepCountIs(3) }));
    expect(inputs).toEqual([{ count: 2, text: 'generated' }]);
  });
});

it('CRU-06/11 strict invalid tool decisions cannot silently call generation', async () => {
  let generations = 0;
  const tools = { choose: tool({ inputSchema: z.object({ route: z.enum(['a', 'b']) }), execute: async () => 'done' }) };
  const execution = await createCognitiveExecutionModel({
    tools,
    strictDecisions: true,
    resolveOperationModel: async () => {
      generations++;
      return fakeModel();
    },
    decide: async () => ({ kind: 'tool', toolName: 'choose', input: { route: 'invalid' } }),
  });
  const chunks = await drain(streamText({ model: execution, tools, prompt: 'Choose', maxRetries: 0 }));
  expect(chunks.some((chunk) => chunk.type === 'error' && String(chunk.error).includes('invalid_action'))).toBe(true);
  expect(generations).toBe(0);
});

it('CRU-06/11 rejects a stale post-generation tool choice instead of reporting a completed task', async () => {
  let generations = 0;
  let turns = 0;
  const tools = { choose: tool({ inputSchema: z.object({ route: z.enum(['a', 'b']) }), execute: async () => 'done' }) };
  const execution = await createCognitiveExecutionModel({
    tools,
    strictDecisions: true,
    resolveOperationModel: async () => {
      generations++;
      return fakeModel(() => textParts('Plan'));
    },
    decide: async () => (++turns === 1 ? { kind: 'system2', operation: 'generation' } : { kind: 'tool', toolName: 'choose', input: { route: 'invalid' } }),
  });
  await expect(drain(streamText({ model: execution, tools, prompt: 'Choose', maxRetries: 0 }))).rejects.toMatchObject({
    code: 'COGNITIVE_OPERATION_UNSUPPORTED',
    reason: 'invalid_action',
  });
  expect(generations).toBe(1);
});

describe('CRU-10/11 explicit mixed argument freshness', () => {
  it.each([
    'removed_tool',
    'removed_property',
    'opened_property',
    'changed_enum',
  ] as const)('rejects %s after selection before requesting generation instead of discarding closed arguments', async (change) => {
    let providerRequests = 0;
    const originalSchema = z.object({ region: z.enum(['old', 'new']), body: z.string() });
    const tools: ToolSet = { write: tool({ inputSchema: originalSchema, execute: async () => 'written' }) };
    const model = await createCognitiveExecutionModel({
      strictDecisions: true,
      model: fakeModel(() => {
        providerRequests++;
        return textParts('unconstrained replacement');
      }),
      tools,
      decide: async () => {
        if (change === 'removed_tool') delete tools.write;
        else {
          const schema =
            change === 'removed_property'
              ? z.object({ body: z.string() })
              : change === 'opened_property'
                ? z.object({ region: z.string(), body: z.string() })
                : z.object({ region: z.literal('new'), body: z.string() });
          tools.write = tool({ inputSchema: schema, execute: async () => 'written' });
        }
        return { kind: 'system2', operation: 'tool_arguments', toolName: 'write', closedArgs: { region: 'old' } };
      },
    });
    await expect(
      model.doStream({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'Write the selected old region' }] }],
        tools: [{ type: 'function', name: 'write', inputSchema: z.toJSONSchema(originalSchema) }],
      }),
    ).rejects.toMatchObject({ code: 'COGNITIVE_OPERATION_UNSUPPORTED', operation: 'tool_arguments' });
    expect(providerRequests).toBe(0);
  });
});

it('COMP-03/04 publishes an accepted decision conclusion without tools or a generative call', async () => {
  const operational = {
    version: 1 as const,
    engine: { kind: 'decision' as const, provider: 'fixture', model: 'finite-choice' },
    durationMs: 4,
    outcomes: [
      {
        kind: 'decision' as const,
        id: 'complete',
        evaluation: 'tool_routing',
        selectedCandidateId: 'DONE',
        candidates: [{ id: 'DONE', description: 'No action necessary' }],
        criteria: 'Does the evidence require an action?',
        measures: { probability: { value: 0.98, meaning: 'exclusive_candidate_probability' as const } },
        evidence: [],
      },
      { kind: 'conclusion' as const, id: 'result', status: 'completed' as const, result: { action: 'none' } },
    ],
  };
  let calls = 0;
  const model = await createCognitiveExecutionModel({
    allowSystem2: false,
    strictDecisions: true,
    tools: {},
    model: fakeModel(() => {
      calls++;
      throw new Error('Generative model must remain unused');
    }),
    decide: async () => ({ kind: 'done', result: operational }),
  });
  const result = streamText({ model, prompt: 'No action is needed.' });
  const chunks = await drain(result);
  expect(JSON.parse(await result.text)).toEqual(operational);
  expect(calls).toBe(0);
  expect(chunks.filter((chunk) => chunk.type === 'tool-call')).toEqual([]);
  expect(await result.totalUsage).toMatchObject({ inputTokens: 0, outputTokens: 0 });
});
