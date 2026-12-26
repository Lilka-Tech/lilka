import { describe, expect, it } from 'bun:test';
import { JournalRetainedParts, JournalTranscriptRetention } from '@/server/lilka/messages/domain/services/journal-transcript-retention';
import { AiContextBudgetExceededError, AiStreamMapper, LilkaContextPreparationError } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES, DEFAULT_TOOL_OUTPUT_MAX_BYTES } from '@/server/lilka/tools/domain/services/tool-output-pruner';
import { desktopStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';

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

describe('AiStreamMapper ToolLoopGuard integration', () => {
  it('warns at 3, short-circuits without re-executing at 6, and stops cleanly via stopWhen at 8', async () => {
    const { MockLanguageModelV3 } = await import('ai/test');
    const { jsonSchema } = await import('ai');
    const usage = { inputTokens: { total: 4, noCache: 4, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } };
    let providerCalls = 0;
    let toolExecutions = 0;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        providerCalls += 1;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({
                type: 'tool-call',
                toolCallId: `call-${providerCalls}`,
                toolName: 'execute_tool',
                input: JSON.stringify({ name: 'run_shell', args: { command: 'bun test' } }),
              });
              controller.enqueue({
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                usage,
              });
              controller.close();
            },
          }),
        };
      },
    });
    const diagnosticsSnapshots: Array<Record<string, unknown>> = [];
    const mapper = new AiStreamMapper();
    const result = await mapper.buildStreamResult({
      settings: {},
      model,
      messages: [{ role: 'user', content: 'Run tests' }],
      tools: {
        execute_tool: {
          inputSchema: jsonSchema({
            type: 'object',
            properties: { name: { type: 'string' }, args: { type: 'object' } },
            required: ['name'],
          }),
          execute: async () => {
            toolExecutions += 1;
            return '[object Object]';
          },
        },
      },
      onLoopGuardDiagnostics: (diagnostics) => diagnosticsSnapshots.push({ ...diagnostics }),
    });

    const toolResults: Array<{ toolCallId?: string; output?: unknown }> = [];
    for await (const chunk of result.fullStream) {
      if (chunk.type === 'tool-result') {
        toolResults.push({ toolCallId: chunk.toolCallId, output: chunk.output });
      }
    }

    expect(providerCalls).toBe(8);
    expect(toolExecutions).toBe(5);
    expect(toolResults).toHaveLength(8);
    expect(toolResults[0]?.output).toBe('[object Object]');
    expect(toolResults[1]?.output).toBe('[object Object]');
    expect(toolResults[2]?.output).toMatchObject({ output: '[object Object]', loopGuardWarning: expect.stringContaining('search_tools') });
    expect(toolResults[5]?.output).toMatchObject({ success: false, code: 'TOOL_LOOP_CIRCUIT_BREAKER' });
    expect(toolResults[7]?.output).toMatchObject({
      success: false,
      code: 'TOOL_LOOP_CIRCUIT_BREAKER',
      loopGuard: expect.objectContaining({ level: 2, consecutiveCalls: 8, stopped: true }),
    });
    expect(diagnosticsSnapshots.at(-1)).toMatchObject({
      totalCalls: 8,
      maxIdenticalCallStreak: 8,
      level1Warnings: 3,
      level2ShortCircuits: 3,
      stopped: true,
      stopReason: 'identical_call_loop',
    });
  });

  it('never interferes with distinct legitimate multi-step tool calls', async () => {
    const { MockLanguageModelV3 } = await import('ai/test');
    const { jsonSchema } = await import('ai');
    const usage = { inputTokens: { total: 4, noCache: 4, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } };
    let step = 0;
    let toolExecutions = 0;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        step += 1;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (step <= 10) {
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: `read-${step}`,
                  toolName: 'file_read',
                  input: JSON.stringify({ path: `src/file-${step}.ts` }),
                });
                controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
              } else {
                controller.enqueue({ type: 'text-start', id: 't' });
                controller.enqueue({ type: 'text-delta', id: 't', delta: 'All 10 files read.' });
                controller.enqueue({ type: 'text-end', id: 't' });
                controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
              }
              controller.close();
            },
          }),
        };
      },
    });
    let diagnosticsCalled = 0;
    const result = await new AiStreamMapper().buildStreamResult({
      settings: {},
      model,
      messages: [{ role: 'user', content: 'Inspect files' }],
      tools: {
        file_read: {
          inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }),
          execute: async (input: { path: string }) => {
            toolExecutions += 1;
            return `content:${input.path}`;
          },
        },
      },
      onLoopGuardDiagnostics: () => {
        diagnosticsCalled += 1;
      },
    });

    for await (const _chunk of result.fullStream) {
      // Drain stream
    }
    expect(toolExecutions).toBe(10);
    expect(diagnosticsCalled).toBe(0);
    expect(await result.text).toBe('All 10 files read.');
  });

  it('augments only the terminal value of streaming tools while preserving preliminary events', async () => {
    const { MockLanguageModelV3 } = await import('ai/test');
    const { jsonSchema } = await import('ai');
    const usage = { inputTokens: { total: 4, noCache: 4, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } };
    let step = 0;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        step += 1;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (step <= 3) {
                controller.enqueue({ type: 'tool-call', toolCallId: `exec-${step}`, toolName: 'execute', input: JSON.stringify({ code: 'return 1;' }) });
                controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
              } else {
                controller.enqueue({ type: 'text-start', id: 'done' });
                controller.enqueue({ type: 'text-delta', id: 'done', delta: 'Recovered' });
                controller.enqueue({ type: 'text-end', id: 'done' });
                controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
              }
              controller.close();
            },
          }),
        };
      },
    });
    const result = await new AiStreamMapper().buildStreamResult({
      settings: {},
      model,
      messages: [{ role: 'user', content: 'Run code' }],
      tools: {
        execute: {
          inputSchema: jsonSchema({ type: 'object', properties: { code: { type: 'string' } }, required: ['code'] }),
          execute: async function* () {
            yield { codeModeEvent: { type: 'code-mode-log', level: 'log', text: 'running' } };
            yield { value: 1 };
          },
        },
      },
    });

    const terminalOutputs: unknown[] = [];
    let codeModeEventCount = 0;
    for await (const chunk of result.fullStream) {
      if (chunk.type === 'tool-result') {
        if (chunk.output && typeof chunk.output === 'object' && 'codeModeEvent' in chunk.output) {
          codeModeEventCount += 1;
          expect('loopGuardWarning' in chunk.output).toBe(false);
        } else if (!('preliminary' in chunk && chunk.preliminary)) {
          terminalOutputs.push(chunk.output);
        }
      }
    }
    expect(codeModeEventCount).toBe(3);
    expect(terminalOutputs).toHaveLength(3);
    expect(terminalOutputs[0]).toEqual({ value: 1 });
    expect(terminalOutputs[2]).toMatchObject({ value: 1, loopGuardWarning: expect.stringContaining('execute') });
  });
});

describe('AiStreamMapper streamWithCompaction mid-generation integrity', () => {
  it('compacts mid-generation past 70% threshold, preserves paired tool-call history, and continues to completion', async () => {
    const { MockLanguageModelV3 } = await import('ai/test');
    const { jsonSchema } = await import('ai');
    const promptsSeen: Array<Array<{ role: string; content: unknown }>> = [];
    let step = 0;
    const model = new MockLanguageModelV3({
      doStream: async (options) => {
        promptsSeen.push(options.prompt as Array<{ role: string; content: unknown }>);
        step += 1;
        const inputTokens = step === 1 ? 1_600 : 120;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (step === 1) {
                controller.enqueue({ type: 'tool-call', toolCallId: 'c1', toolName: 'file_read', input: JSON.stringify({ path: 'a.ts' }) });
                controller.enqueue({
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                  usage: {
                    inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 10, text: 10, reasoning: 0 },
                  },
                });
              } else {
                controller.enqueue({ type: 'text-start', id: 'final' });
                controller.enqueue({ type: 'text-delta', id: 'final', delta: 'Finished after compaction' });
                controller.enqueue({ type: 'text-end', id: 'final' });
                controller.enqueue({
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: {
                    inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 10, text: 10, reasoning: 0 },
                  },
                });
              }
              controller.close();
            },
          }),
        };
      },
    });

    const mapper = new AiStreamMapper();
    const events: string[] = [];
    let text = '';
    for await (const event of mapper.streamWithCompaction({
      buildInput: {
        settings: {},
        model,
        messages: [{ role: 'user', content: 'Analyze a.ts and finish' }],
        tools: {
          file_read: {
            inputSchema: jsonSchema({ type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }),
            execute: async () => 'export const a = 1;',
          },
        },
        contextWindow: 2_000,
      },
      compactionService: {
        compact: async ({ steps }) => ({
          summary: 'Read a.ts successfully.',
          retainedSteps: steps,
          fallbackUsed: false,
        }),
      },
      userPrompt: 'Analyze a.ts and finish',
    })) {
      events.push(event.type);
      if (event.type === 'text-delta') text += event.text;
    }

    expect(events).toContain('context-compaction-started');
    expect(events).toContain('context-compaction-completed');
    expect(text).toBe('Finished after compaction');
    expect(promptsSeen).toHaveLength(2);
    // Resumed prompt keeps leading user goal, merges summary + tool-call into one assistant message, and pairs the tool result.
    const resumedRoles = promptsSeen[1].map((msg) => msg.role);
    expect(resumedRoles).toEqual(['user', 'assistant', 'tool']);
    expect(JSON.stringify(promptsSeen[1][1])).toContain('Read a.ts successfully.');
    expect(JSON.stringify(promptsSeen[1][1])).toContain('c1');
    expect(JSON.stringify(promptsSeen[1][2])).toContain('export const a = 1;');
  });

  it('does not spuriously compact when the model already finished with stop on a step above threshold', async () => {
    const { MockLanguageModelV3 } = await import('ai/test');
    const { jsonSchema } = await import('ai');
    let step = 0;
    let compactCalls = 0;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        step += 1;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (step === 1) {
                controller.enqueue({ type: 'tool-call', toolCallId: 'c1', toolName: 'ping', input: '{}' });
                controller.enqueue({
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                  usage: {
                    inputTokens: { total: 400, noCache: 400, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 5, text: 5, reasoning: 0 },
                  },
                });
              } else {
                controller.enqueue({ type: 'text-start', id: 'done' });
                controller.enqueue({ type: 'text-delta', id: 'done', delta: 'Final answer' });
                controller.enqueue({ type: 'text-end', id: 'done' });
                controller.enqueue({
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: {
                    inputTokens: { total: 1_900, noCache: 1_900, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 5, text: 5, reasoning: 0 },
                  },
                });
              }
              controller.close();
            },
          }),
        };
      },
    });

    const mapper = new AiStreamMapper();
    const events: string[] = [];
    for await (const event of mapper.streamWithCompaction({
      buildInput: {
        settings: {},
        model,
        messages: [{ role: 'user', content: 'Ping and finish' }],
        tools: {
          ping: { inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: async () => 'pong' },
        },
        contextWindow: 2_000,
      },
      compactionService: {
        compact: async () => {
          compactCalls += 1;
          return { summary: 'unused', retainedSteps: [], fallbackUsed: false };
        },
      },
      userPrompt: 'Ping and finish',
    })) {
      events.push(event.type);
    }

    expect(compactCalls).toBe(0);
    expect(events).not.toContain('context-compaction-started');
    expect(events.at(-1)).toBe('finish');
  });
});

describe('AiStreamMapper bounded stream part capture (G1 regression)', () => {
  it('strips multi-megabyte start-step.request / finish-step.response envelopes and prunes oversized tool parts before JournalTranscriptRetention', () => {
    const baseline = desktopStreamBudget.snapshot().usedBytes;
    const mapper = new AiStreamMapper();
    const retention = new JournalTranscriptRetention();
    const state = mapper.createState();
    state.streamParts = new JournalRetainedParts(retention);

    try {
      // Reproduce Harbor fix-ocaml-gc step 37 -> step 38: cumulative request body crosses ~1 MiB
      // (>8 MiB under formatCopies=4 jsonEncodingAllowance) plus 583 KB compiler/git output and 300 KB file_write input.
      const cumulativeHistoryBody = {
        contents: Array.from({ length: 10 }, (_, idx) => ({
          role: 'user',
          parts: [{ text: `step-${idx}:\n${'runtime/major_gc.c | 2231 +++\n'.repeat(3_500)}` }],
        })),
      };
      expect(Buffer.byteLength(JSON.stringify(cumulativeHistoryBody), 'utf8')).toBeGreaterThan(1_000_000);

      for (let step = 0; step < 38; step += 1) {
        mapper.captureChunk(
          {
            type: 'start-step',
            request: { body: cumulativeHistoryBody },
            warnings: [],
          } as never,
          state,
        );
        mapper.captureChunk(
          {
            type: 'tool-call',
            toolCallId: `call-${step}`,
            toolName: step === 37 ? 'file_write' : 'execute',
            input: step === 37 ? { path: 'runtime/major_gc.c', content: 'int x = 1;\n'.repeat(30_000) } : { code: 'return 1;' },
          } as never,
          state,
        );
        mapper.captureChunk(
          {
            type: 'tool-result',
            toolCallId: `call-${step}`,
            toolName: step === 37 ? 'file_write' : 'execute',
            input: step === 37 ? { path: 'runtime/major_gc.c', content: 'int x = 1;\n'.repeat(30_000) } : { code: 'return 1;' },
            output: step === 37 ? { stdout: 'file.ml | 100 ++\n'.repeat(35_000), exitCode: 0 } : { ok: true },
          } as never,
          state,
        );
        mapper.captureChunk(
          {
            type: 'finish-step',
            finishReason: 'tool-calls',
            usage: { inputTokens: 277_216, outputTokens: 54, totalTokens: 277_270 },
            response: { id: `resp-${step}`, timestamp: new Date(), modelId: 'gemini', body: { huge: 'R'.repeat(600_000) } },
            providerMetadata: undefined,
          } as never,
          state,
        );
      }
      mapper.captureChunk({ type: 'raw', rawValue: { frame: 'W'.repeat(1_200_000) } } as never, state);

      expect(retention.hasSemanticOutput).toBe(true);
      expect(retention.externalized).toBe(true);
      expect(retention.snapshot().retainedBytes).toBeLessThan(64 * 1024);

      const storedStart = mapper.toStoredStreamPart({ type: 'start-step', request: { body: cumulativeHistoryBody }, warnings: [] } as never);
      expect(storedStart).toEqual({ type: 'start-step', occurredAt: expect.any(String) });
      expect('request' in storedStart).toBe(false);

      const storedFinish = mapper.toStoredStreamPart({
        type: 'finish-step',
        finishReason: 'tool-calls',
        usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
        response: { id: 'r1', body: 'HUGE' },
      } as never);
      expect('response' in storedFinish).toBe(false);

      const storedResult = mapper.toStoredStreamPart({
        type: 'tool-result',
        toolCallId: 'huge-1',
        toolName: 'execute',
        input: { huge: 'I'.repeat(300_000) },
        output: { stdout: 'O'.repeat(600_000) },
      } as never);
      expect('input' in storedResult).toBe(false);
      expect(Buffer.byteLength(JSON.stringify(storedResult.output), 'utf8')).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_BYTES);
    } finally {
      retention.clear();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  });

  it('prunes oversized tool-result chunks in normalizeChunk and outbound model messages to 24 KB while preserving 128 KB journal cap', () => {
    const mapper = new AiStreamMapper();
    const fortyKbOutput = { stdout: 'Z'.repeat(40_000) };

    // Journal storage preserves up to 128 KB intact
    const stored = mapper.toStoredStreamPart({
      type: 'tool-result',
      toolCallId: 'journal-40k',
      toolName: 'run_shell',
      output: fortyKbOutput,
    } as never) as { output: { stdout?: string; truncated?: boolean } };
    expect(stored.output.stdout).toBe(fortyKbOutput.stdout);
    expect(stored.output.truncated).toBeUndefined();

    // Model-facing normalizeChunk enforces the tighter 24 KB model cap
    const normalized = mapper.normalizeChunk({
      type: 'tool-result',
      toolCallId: 'big-norm',
      toolName: 'run_shell',
      output: fortyKbOutput,
    } as never) as { type: string; output: { truncated?: boolean } };
    expect(normalized.type).toBe('tool-result');
    expect(normalized.output.truncated).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(normalized.output), 'utf8')).toBeLessThanOrEqual(DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES);

    // Outbound provider prompt bounds replayed tool-result messages to 24 KB
    const prepared = mapper.prepareProviderPrompt({
      systemPrompt: 'System',
      instructionBlocks: [],
      messages: [
        { role: 'user', content: 'Run tests' },
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c-40k', toolName: 'run_shell', input: { command: 'bun test' } }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c-40k', toolName: 'run_shell', output: { type: 'text', value: 'L'.repeat(40_000) } }] },
      ],
    });
    const toolMsg = prepared.messages.find((m) => m.role === 'tool');
    const toolPart = Array.isArray(toolMsg?.content) ? (toolMsg.content[0] as { output: { value: string } }) : null;
    expect(toolPart?.output.value).toContain('truncated: original');
    expect(Buffer.byteLength(JSON.stringify(toolPart?.output.value ?? ''), 'utf8')).toBeLessThanOrEqual(DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES);
  });

  it('streams line_run progress events immediately as preliminary events without 1-step lag or loopGuard mutation', async () => {
    const { MockLanguageModelV3 } = await import('ai/test');
    const { jsonSchema } = await import('ai');
    const usage = { inputTokens: { total: 4, noCache: 4, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } };
    let step = 0;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        step += 1;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (step === 1) {
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: 'run-line-1',
                  toolName: 'execute_tools',
                  input: JSON.stringify({ name: 'create_task', args: { lineId: 'l1', input: 'ship' } }),
                });
                controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
              } else {
                controller.enqueue({ type: 'text-start', id: 'done' });
                controller.enqueue({ type: 'text-delta', id: 'done', delta: 'Completed.' });
                controller.enqueue({ type: 'text-end', id: 'done' });
                controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
              }
              controller.close();
            },
          }),
        };
      },
    });

    const eventsObservedBeforeTerminal: string[] = [];
    let releaseTerminal!: () => void;
    const terminalGate = new Promise<void>((resolve) => {
      releaseTerminal = resolve;
    });

    const result = await new AiStreamMapper().buildStreamResult({
      settings: {},
      model,
      messages: [{ role: 'user', content: 'Run line' }],
      tools: {
        execute_tools: {
          inputSchema: jsonSchema({ type: 'object', properties: { name: { type: 'string' }, args: { type: 'object' } } }),
          execute: async function* () {
            yield { entity: 'line_run', action: 'progress', taskId: 't1', lineId: 'l1', status: 'running', stepName: 'Implementer' };
            await terminalGate;
            yield { success: true, entity: 'line_run', action: 'completed', status: 'completed' };
          },
        },
      },
    });

    const allOutputs: Array<{ preliminary?: boolean; output: unknown }> = [];
    for await (const chunk of result.fullStream) {
      if (chunk.type === 'tool-result') {
        const out = chunk.output as { entity?: string; action?: string; stepName?: string };
        allOutputs.push({ preliminary: chunk.preliminary, output: chunk.output });
        if (out?.entity === 'line_run' && out.action === 'progress') {
          eventsObservedBeforeTerminal.push(String(out.stepName));
          releaseTerminal();
        }
      }
    }

    // Progress event was yielded while the generator was still blocked on terminalGate (proving 0-step lag!)
    expect(eventsObservedBeforeTerminal).toEqual(['Implementer']);
    expect(allOutputs.some((entry) => (entry.output as { action?: string })?.action === 'completed')).toBe(true);
  });
});

describe('AiStreamMapper post-compaction preflight budget guard (G9 regression)', () => {
  it('progressively prunes and drops giant retainedSteps so post-compaction resume never throws AI_CONTEXT_BUDGET_EXCEEDED', async () => {
    const { MockLanguageModelV3 } = await import('ai/test');
    const { jsonSchema } = await import('ai');
    const promptsSeen: Array<Array<{ role: string; content: unknown }>> = [];
    let callCount = 0;

    const model = new MockLanguageModelV3({
      doStream: async (options) => {
        callCount += 1;
        promptsSeen.push(options.prompt as Array<{ role: string; content: unknown }>);
        const currentCall = callCount;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (currentCall === 1) {
                controller.enqueue({ type: 'tool-call', toolCallId: 'c1', toolName: 'run_shell', input: '{"command":"make"}' });
                controller.enqueue({
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                  usage: {
                    inputTokens: { total: 4_500, noCache: 4_500, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 20, text: 20, reasoning: 0 },
                  },
                });
              } else {
                controller.enqueue({ type: 'text-start', id: 'resumed' });
                controller.enqueue({ type: 'text-delta', id: 'resumed', delta: 'Resumed cleanly within budget' });
                controller.enqueue({ type: 'text-end', id: 'resumed' });
                controller.enqueue({
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: {
                    inputTokens: { total: 800, noCache: 800, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 10, text: 10, reasoning: 0 },
                  },
                });
              }
              controller.close();
            },
          }),
        };
      },
    });

    const mapper = new AiStreamMapper();
    // Simulate fix-ocaml-gc__nXPCkTY: compaction returns giant unpruned retainedSteps (~120 KB each)
    // that blow past the 5,000-token contextWindow (safeInputTokens = 3,500) unless fitted before resume.
    const giantRetainedSteps = Array.from({ length: 6 }, (_, idx) => [
      { type: 'tool-call' as const, toolCallId: `giant-${idx}`, toolName: 'run_shell', input: { command: `step ${idx}` } },
      { type: 'tool-result' as const, toolCallId: `giant-${idx}`, toolName: 'run_shell', output: `build-log-${idx}:${'B'.repeat(40_000)}` },
    ]).flat();

    let text = '';
    const events: string[] = [];
    for await (const event of mapper.streamWithCompaction({
      buildInput: {
        settings: {},
        model,
        messages: [{ role: 'user', content: 'Fix the OCaml GC bug' }],
        tools: {
          run_shell: {
            inputSchema: jsonSchema({ type: 'object', properties: { command: { type: 'string' } }, required: ['command'] }),
            execute: async () => ({ output: 'ok', exitCode: 0 }),
          },
        },
        contextWindow: 5_000,
      },
      compactionService: {
        compact: async () => ({
          summary: 'Identified root cause in major_gc.c; ready to patch and re-run make.',
          retainedSteps: giantRetainedSteps,
          fallbackUsed: false,
        }),
      },
      userPrompt: 'Fix the OCaml GC bug',
    })) {
      events.push(event.type);
      if (event.type === 'text-delta') text += event.text;
    }

    expect(events).toContain('context-compaction-completed');
    expect(text).toBe('Resumed cleanly within budget');
    expect(promptsSeen).toHaveLength(2);
    expect(JSON.stringify(promptsSeen[1])).toContain('Identified root cause in major_gc.c');
    expect(JSON.stringify(promptsSeen[1]).length).toBeLessThan(5_000 * 2.4);
  });

  it('falls back to summary-only when retainedSteps cannot fit even after pruning', async () => {
    const { MockLanguageModelV3 } = await import('ai/test');
    const { jsonSchema } = await import('ai');
    const promptsSeen: Array<Array<{ role: string; content: unknown }>> = [];
    let callCount = 0;

    const model = new MockLanguageModelV3({
      doStream: async (options) => {
        callCount += 1;
        promptsSeen.push(options.prompt as Array<{ role: string; content: unknown }>);
        const currentCall = callCount;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (currentCall === 1) {
                controller.enqueue({ type: 'tool-call', toolCallId: 'c1', toolName: 'ping', input: '{}' });
                controller.enqueue({
                  type: 'finish',
                  finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
                  usage: {
                    inputTokens: { total: 1_900, noCache: 1_900, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 5, text: 5, reasoning: 0 },
                  },
                });
              } else {
                controller.enqueue({ type: 'text-start', id: 'done' });
                controller.enqueue({ type: 'text-delta', id: 'done', delta: 'Summary-only resume succeeded' });
                controller.enqueue({ type: 'text-end', id: 'done' });
                controller.enqueue({
                  type: 'finish',
                  finishReason: { unified: 'stop', raw: 'stop' },
                  usage: {
                    inputTokens: { total: 400, noCache: 400, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 10, text: 10, reasoning: 0 },
                  },
                });
              }
              controller.close();
            },
          }),
        };
      },
    });

    const mapper = new AiStreamMapper();
    // 25 retained pairs even at 1 KiB each would exceed a 2,000-token contextWindow (safe budget 1,400).
    const manySteps = Array.from({ length: 25 }, (_, idx) => [
      { type: 'tool-call' as const, toolCallId: `many-${idx}`, toolName: 'ping', input: { seq: idx, pad: 'P'.repeat(800) } },
      { type: 'tool-result' as const, toolCallId: `many-${idx}`, toolName: 'ping', output: `res-${idx}-${'R'.repeat(800)}` },
    ]).flat();

    let text = '';
    for await (const event of mapper.streamWithCompaction({
      buildInput: {
        settings: {},
        model,
        messages: [{ role: 'user', content: 'Continue tightly' }],
        tools: {
          ping: { inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: async () => 'pong' },
        },
        contextWindow: 2_000,
      },
      compactionService: {
        compact: async () => ({
          summary: 'Compact summary of prior work.',
          retainedSteps: manySteps,
          fallbackUsed: false,
        }),
      },
      userPrompt: 'Continue tightly',
    })) {
      if (event.type === 'text-delta') text += event.text;
    }

    expect(text).toBe('Summary-only resume succeeded');
    expect(promptsSeen).toHaveLength(2);
    expect(JSON.stringify(promptsSeen[1])).toContain('Compact summary of prior work.');
  });
});
