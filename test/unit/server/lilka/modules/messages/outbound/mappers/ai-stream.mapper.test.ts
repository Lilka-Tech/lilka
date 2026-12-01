import { describe, expect, it } from 'bun:test';
import { AiContextBudgetExceededError, AiStreamMapper, LilkaContextPreparationError } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';

describe('AiStreamMapper', () => {
  const mapper = new AiStreamMapper();

  it('normalizes AI SDK stream chunks to domain stream chunks', () => {
    expect(mapper.normalizeChunk({ type: 'text-delta', text: 'hello' } as any)).toEqual({ type: 'text-delta', text: 'hello' });
    expect(mapper.normalizeChunk({ type: 'reasoning-delta', text: 'thinking' } as any)).toEqual({
      type: 'reasoning-delta',
      text: 'thinking',
    });
    expect(mapper.normalizeChunk({ type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: { path: 'a.ts' } } as any)).toEqual({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'read_file',
      input: { path: 'a.ts' },
    });
    expect(mapper.normalizeChunk({ type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: 'ok' } as any)).toEqual({
      type: 'tool-result',
      toolCallId: 'call-1',
      toolName: 'read_file',
      output: 'ok',
    });
    expect(mapper.normalizeChunk({ type: 'tool-error', toolCallId: 'call-1', toolName: 'read_file', error: 'failed' } as any)).toEqual({
      type: 'tool-error',
      toolCallId: 'call-1',
      toolName: 'read_file',
      error: 'failed',
    });
  });

  it('captures text, usage, finish reason, metadata and stored stream parts', () => {
    const state = mapper.createState();

    mapper.captureChunk({ type: 'text-delta', text: 'hel' } as any, state);
    mapper.captureChunk({ type: 'text-delta', text: 'lo' } as any, state);
    mapper.captureChunk(
      {
        type: 'finish',
        finishReason: 'stop',
        totalUsage: { inputTokens: 2, outputTokens: 3, totalTokens: 5, reasoningTokens: 1, cachedInputTokens: 0 },
        providerMetadata: { provider: { id: 'meta' } },
      } as any,
      state,
    );

    const result = mapper.toGenerationResult(state);
    expect(result.streamParts.every((part) => typeof part.occurredAt === 'string')).toBeTrue();
    expect(result).toEqual({
      text: 'hello',
      streamParts: [
        { type: 'text-delta', text: 'hel', occurredAt: expect.any(String) },
        { type: 'text-delta', text: 'lo', occurredAt: expect.any(String) },
        {
          type: 'finish',
          finishReason: 'stop',
          totalUsage: { inputTokens: 2, outputTokens: 3, totalTokens: 5, reasoningTokens: 1, cachedInputTokens: 0 },
          providerMetadata: { provider: { id: 'meta' } },
          occurredAt: expect.any(String),
        },
      ],
      usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5, reasoningTokens: 1, cachedInputTokens: 0 },
      finishReason: 'stop',
      providerMetadata: { provider: { id: 'meta' } },
    });
  });

  it('captures fallback text as a text delta', () => {
    const state = mapper.createState();
    const chunk = mapper.captureFallbackText('fallback', state);

    expect(mapper.normalizeChunk(chunk)).toEqual({ type: 'text-delta', text: 'fallback' });
    expect(mapper.toGenerationResult(state).text).toBe('fallback');
    expect(state.streamParts).toEqual([{ type: 'text-delta', id: 'fallback', text: 'fallback', occurredAt: expect.any(String) }]);
  });

  it('accumulates subagent results into generation state', () => {
    const state = mapper.createState();

    mapper.captureSubagentResult(state, {
      text: 'child output',
      usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
      providerMetadata: { child: true },
    });

    expect(state.accumulatedText).toBe('\n[Subagent result]: child output\n');
    expect(state.usage).toEqual({ inputTokens: 1, outputTokens: 2, totalTokens: 3 });
    expect(state.providerMetadata).toEqual({ child: true });
  });

  it('maps unknown AI SDK events to generic stream events', () => {
    expect(mapper.normalizeChunk({ type: 'start-step' } as any)).toEqual({ type: 'stream-event', eventType: 'start-step' });
  });

  it('builds AI SDK-valid compacted messages and drops orphan tool parts', async () => {
    const messages = await mapper.buildCompactedMessages('summary', [
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: { path: 'a.ts' } },
      { type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: 'ok' },
      { type: 'tool-result', toolCallId: 'orphan', toolName: 'read_file', output: 'ignored' },
    ] as any);

    expect(messages).toEqual([
      { role: 'assistant', content: 'summary' },
      { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: { path: 'a.ts' } }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: { type: 'text', value: 'ok' } }] },
    ]);
    expect(JSON.stringify(messages)).not.toContain('continue');
    expect(JSON.stringify(messages)).not.toContain('CONTEXT CHECKPOINT');
  });

  it('rejects a request above the known safe context budget before provider I/O', async () => {
    await expect(
      mapper.buildStreamResult({
        settings: {},
        model: {} as any,
        messages: [{ role: 'user', content: 'x'.repeat(400) }],
        tools: {},
        contextWindow: 100,
      }),
    ).rejects.toBeInstanceOf(AiContextBudgetExceededError);
  });

  it('does not double-count the output reserve inside the context threshold', async () => {
    const result = await mapper.buildStreamResult({
      settings: {},
      model: {
        specificationVersion: 'v2',
        provider: 'test',
        modelId: 'test',
        doStream: async () => ({ stream: new ReadableStream() }),
      } as any,
      messages: [{ role: 'user', content: 'x'.repeat(12_000) }],
      tools: {},
      contextWindow: 8_192,
    });

    expect(result.fullStream).toBeDefined();
  });

  it('rejects a dense local-model prompt before LM Studio exceeds an 8192-token window', async () => {
    await expect(
      mapper.buildStreamResult({
        settings: {},
        model: {} as any,
        messages: [{ role: 'user', content: 'x'.repeat(14_000) }],
        tools: {},
        contextWindow: 8_192,
      }),
    ).rejects.toBeInstanceOf(AiContextBudgetExceededError);
  });

  it('sends one leading system message for Qwen-compatible chat templates', async () => {
    let providerPrompt: Array<{ role: string; content: unknown }> = [];
    const result = await mapper.buildStreamResult({
      settings: {},
      model: {
        specificationVersion: 'v2',
        provider: 'test',
        modelId: 'qwen-test',
        doStream: async (options: { prompt: Array<{ role: string; content: unknown }> }) => {
          providerPrompt = options.prompt;
          return { stream: new ReadableStream({ start: (controller) => controller.close() }) };
        },
      } as any,
      systemPrompt: 'Primary agent prompt.',
      instructionBlocks: [{ source: 'skill:skill-1', content: 'Attached skill instructions.' }],
      messages: [
        { role: 'user', content: 'Earlier request' },
        { role: 'system', content: 'Legacy system context' },
        { role: 'user', content: 'Current request' },
      ],
      tools: {},
    });

    for await (const _chunk of result.fullStream) {
      // Drain the SDK stream so the provider request is constructed.
    }

    expect(providerPrompt.filter((message) => message.role === 'system')).toHaveLength(1);
    expect(providerPrompt[0]).toEqual({
      role: 'system',
      content: expect.stringContaining('Primary agent prompt.\n\nAttached skill instructions.\n\nLegacy system context'),
    });
    expect(providerPrompt.slice(1).map((message) => message.role)).toEqual(['user', 'user']);
  });

  it('keeps user and project memory as separate system messages for compatible providers', async () => {
    let providerPrompt: Array<{ role: string; content: unknown }> = [];
    const result = await mapper.buildStreamResult({
      settings: {},
      model: {
        specificationVersion: 'v2',
        provider: 'test',
        modelId: 'hosted-test',
        doStream: async (options: { prompt: Array<{ role: string; content: unknown }> }) => {
          providerPrompt = options.prompt;
          return { stream: new ReadableStream({ start: (controller) => controller.close() }) };
        },
      } as any,
      systemPrompt: 'Primary agent prompt.',
      systemMessageMode: 'multiple',
      instructionBlocks: [
        { source: 'memory:user', content: 'Private preference.' },
        { source: 'memory:project', content: 'Project rule.' },
      ],
      messages: [{ role: 'user', content: 'Current request' }],
      tools: {},
    });

    for await (const _chunk of result.fullStream) {
      // Drain the SDK stream so the provider request is constructed.
    }

    expect(providerPrompt.filter((message) => message.role === 'system')).toHaveLength(3);
    expect(providerPrompt.map((message) => message.role)).toEqual(['system', 'system', 'system', 'user']);
    expect(JSON.stringify(providerPrompt)).toContain('Private preference.');
    expect(JSON.stringify(providerPrompt)).toContain('Project rule.');
    expect(JSON.stringify(providerPrompt)).not.toContain('LILKA INSTRUCTION');
  });

  it('folds every instruction into account-provider instructions without system messages', async () => {
    let providerPrompt: Array<{ role: string; content: unknown }> = [];
    let providerOptions: unknown;
    const result = await mapper.buildStreamResult({
      settings: {},
      model: {
        specificationVersion: 'v2',
        provider: 'test',
        modelId: 'account-test',
        doStream: async (options: { prompt: Array<{ role: string; content: unknown }>; providerOptions?: unknown }) => {
          providerPrompt = options.prompt;
          providerOptions = options.providerOptions;
          return { stream: new ReadableStream({ start: (controller) => controller.close() }) };
        },
      } as any,
      systemPrompt: 'Primary agent prompt.',
      systemMessageMode: 'provider-instructions',
      instructionBlocks: [{ source: 'memory:user', content: 'Private preference.' }],
      messages: [{ role: 'user', content: 'Current request' }],
      tools: {},
    });

    for await (const _chunk of result.fullStream) {
      // Drain the SDK stream so the provider request is constructed.
    }

    expect(providerPrompt.some((message) => message.role === 'system')).toBe(false);
    expect(JSON.stringify(providerOptions)).toContain('Primary agent prompt.');
    expect(JSON.stringify(providerOptions)).toContain('Private preference.');
    expect(JSON.stringify(providerOptions)).not.toContain('LILKA INSTRUCTION');
  });

  it('classifies an unsuccessful automatic budget recovery as Lilka preparation failure', async () => {
    let recoveryCalls = 0;
    await expect(
      mapper.buildStreamResult({
        settings: {},
        model: {} as any,
        messages: [
          { role: 'assistant', content: 'old context' },
          { role: 'user', content: 'x'.repeat(400) },
        ],
        tools: {},
        contextWindow: 100,
        recoverFromContextBudget: async () => {
          recoveryCalls += 1;
          return { messages: [{ role: 'user', content: 'x'.repeat(400) }] };
        },
      }),
    ).rejects.toBeInstanceOf(LilkaContextPreparationError);
    expect(recoveryCalls).toBe(1);
  });

  it('rebuilds an oversized request before marking provider I/O as started', async () => {
    const lifecycle: string[] = [];
    const result = await mapper.buildStreamResult({
      settings: {},
      model: {
        specificationVersion: 'v2',
        provider: 'test',
        modelId: 'test',
        doStream: async () => ({ stream: new ReadableStream() }),
      } as any,
      messages: [
        { role: 'assistant', content: 'x'.repeat(5_000) },
        { role: 'user', content: 'continue' },
      ],
      tools: {},
      contextWindow: 2_000,
      recoverFromContextBudget: async () => {
        lifecycle.push('compacted');
        return {
          messages: [
            { role: 'assistant', content: '[CONTEXT CHECKPOINT]\nshort summary' },
            { role: 'user', content: 'continue' },
          ],
        };
      },
      onProviderRequest: () => lifecycle.push('provider-request'),
    });

    expect(result.fullStream).toBeDefined();
    expect(lifecycle).toEqual(['compacted', 'provider-request']);
  });

  it('streams preflight compaction activity and progressively fits an oversized summary', async () => {
    let providerRequests = 0;
    const stream = mapper.streamWithCompaction({
      buildInput: {
        settings: {},
        model: {
          specificationVersion: 'v2',
          provider: 'test',
          modelId: 'test',
          doStream: async () => {
            providerRequests += 1;
            return { stream: new ReadableStream({ start: (controller) => controller.close() }) };
          },
        } as any,
        messages: [
          { role: 'assistant', content: 'x'.repeat(5_000) },
          { role: 'user', content: 'continue' },
        ],
        tools: {},
        contextWindow: 2_000,
        recoverFromContextBudget: async () => ({
          messages: [
            { role: 'assistant', content: `oversized summary ${'y'.repeat(5_000)}` },
            { role: 'user', content: 'continue' },
          ],
        }),
      },
      compactionService: {} as any,
      userPrompt: 'continue',
    });

    const eventTypes: string[] = [];
    for await (const event of stream) eventTypes.push(event.type);

    expect(eventTypes.slice(0, 2)).toEqual(['context-compaction-started', 'context-compaction-completed']);
    expect(providerRequests).toBe(1);
  });
});

for (const accepted of [true, false]) {
  it(`SDK makes ${accepted ? 'one provider request for accepted' : 'a second provider request for rejected'} team submission`, async () => {
    const { MockLanguageModelV3 } = await import('ai/test');
    const { jsonSchema } = await import('ai');
    let requests = 0;
    const usage = { inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
    const model = new MockLanguageModelV3({
      doStream: async () => {
        requests++;
        if (accepted && requests > 1) throw new Error('UNEXPECTED_POST_SUBMIT_INFERENCE');
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (requests === 1) controller.enqueue({ type: 'tool-call', toolCallId: 'submit', toolName: 'submit_result', input: '{}' });
              else {
                controller.enqueue({ type: 'text-start', id: 'retry' });
                controller.enqueue({ type: 'text-delta', id: 'retry', delta: 'Try again' });
                controller.enqueue({ type: 'text-end', id: 'retry' });
              }
              controller.enqueue({
                type: 'finish',
                finishReason: { unified: requests === 1 ? 'tool-calls' : 'stop', raw: requests === 1 ? 'tool-calls' : 'stop' },
                usage,
              });
              controller.close();
            },
          }),
        };
      },
    });
    const result = await new AiStreamMapper().buildStreamResult({
      settings: {},
      model,
      messages: [{ role: 'user', content: 'Synthesize' }],
      tools: {
        submit_result: { inputSchema: jsonSchema({ type: 'object', properties: {}, additionalProperties: false }), execute: async () => ({ accepted }) },
      },
      stopAfterAcceptedSubmit: true,
    });
    const chunks: unknown[] = [];
    for await (const chunk of result.fullStream) chunks.push(chunk);
    expect(requests).toBe(accepted ? 1 : 2);
    expect(chunks).toContainEqual(expect.objectContaining({ type: 'tool-result', toolName: 'submit_result', output: { accepted } }));
  });
}
