import { describe, expect, test } from 'bun:test';
import { generateText, jsonSchema, type TextStreamPart, type ToolSet } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { repairWhitespaceToolCall } from '@/server/lilka/messages/domain/services/tool-call-repair.helper';
import { buildNonStreamingAiResult } from '@/server/lilka/messages/outbound/mappers/non-streaming-fallback.helper';

describe('buildNonStreamingAiResult', () => {
  test('emits live tool-call before tool finishes, deduplicates step tool events, and emits reasoning/text/finish', async () => {
    const timeline: string[] = [];
    let releaseTool!: () => void;
    const toolGate = new Promise<void>((resolve) => {
      releaseTool = resolve;
    });

    const tools: ToolSet = {
      wait_for_task: {
        description: 'Waits for a Line task',
        inputSchema: {} as never,
        execute: async (input: unknown) => {
          timeline.push('tool-exec-start');
          await toolGate;
          timeline.push('tool-exec-end');
          return { done: true, input };
        },
      } as ToolSet[string],
    };

    const capturedBodies: unknown[] = [];

    const result = buildNonStreamingAiResult({
      tools,
      callOptions: { model: 'fake-model' },
      onStepCaptured: async (step) => {
        capturedBodies.push(step.request?.body);
      },
      generateText: async (opts) => {
        const wrappedTools = opts.tools as ToolSet;
        const onStepFinish = opts.onStepFinish as (step: Record<string, unknown>) => Promise<void>;
        const toolOutput = await (wrappedTools.wait_for_task.execute as (i: unknown, o: unknown) => Promise<unknown>)(
          { taskId: 't-1' },
          { toolCallId: 'call-1' },
        );
        await onStepFinish({
          reasoningText: 'Thinking about next step',
          toolCalls: [{ toolCallId: 'call-1', toolName: 'wait_for_task', input: { taskId: 't-1' } }],
          toolResults: [{ toolCallId: 'call-1', toolName: 'wait_for_task', output: toolOutput }],
          text: '',
          finishReason: 'tool-calls',
          usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
          request: { body: { step: 1 } },
        });
        await onStepFinish({
          text: 'All checks passed.',
          finishReason: 'stop',
          usage: { inputTokens: 140, outputTokens: 15, totalTokens: 155 },
          request: { body: { step: 2 } },
        });
        return {
          text: 'All checks passed.',
          finishReason: 'stop',
          totalUsage: { inputTokens: 240, outputTokens: 35, totalTokens: 275 },
        };
      },
    });

    const chunks: Array<TextStreamPart<ToolSet>> = [];
    const iterator = result.fullStream[Symbol.asyncIterator]();

    // First chunk must arrive while the tool is still paused inside toolGate
    const first = await iterator.next();
    expect(first.done).toBe(false);
    expect(first.value.type).toBe('tool-call');
    timeline.push('observed-tool-call-live');
    chunks.push(first.value as TextStreamPart<ToolSet>);

    releaseTool();

    while (true) {
      const next = await iterator.next();
      if (next.done) break;
      chunks.push(next.value as TextStreamPart<ToolSet>);
    }

    expect(timeline.indexOf('observed-tool-call-live')).toBeLessThan(timeline.indexOf('tool-exec-end'));
    expect(chunks.filter((c) => c.type === 'tool-call')).toHaveLength(1);
    expect(chunks.filter((c) => c.type === 'tool-result')).toHaveLength(1);
    expect(chunks.some((c) => c.type === 'reasoning-delta' && c.text === 'Thinking about next step')).toBe(true);
    expect(chunks.some((c) => c.type === 'text-delta' && c.text === 'All checks passed.')).toBe(true);
    expect(chunks.at(-1)?.type).toBe('finish');
    expect(await result.text).toBe('All checks passed.');
    expect(capturedBodies).toEqual([{ step: 1 }, { step: 2 }]);
  });

  test('propagates provider errors cleanly through fullStream and emits tool-error on tool failure', async () => {
    const tools: ToolSet = {
      boom: {
        description: 'Fails',
        inputSchema: {} as never,
        execute: async () => {
          throw new Error('tool exploded');
        },
      } as ToolSet[string],
    };

    const result = buildNonStreamingAiResult({
      tools,
      callOptions: {},
      generateText: async (opts) => {
        const wrappedTools = opts.tools as ToolSet;
        await (wrappedTools.boom.execute as (i: unknown, o: unknown) => Promise<unknown>)({}, { toolCallId: 'call-err' });
        return { text: '' };
      },
    });

    const seen: string[] = [];
    let caught: unknown;
    try {
      for await (const chunk of result.fullStream) {
        seen.push(chunk.type);
      }
    } catch (err) {
      caught = err;
    }

    expect(seen).toEqual(['tool-call', 'tool-error']);
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe('tool exploded');
  });

  test('wires repairWhitespaceToolCall by default so leading-space tool names succeed in non-streaming generateText', async () => {
    const usage = {
      inputTokens: { total: 8, noCache: 8, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 4, text: 4, reasoning: 0 },
    };
    let capturedRepairHook: unknown;
    const model = new MockLanguageModelV3({
      doGenerate: async () => ({
        content: [
          {
            type: 'tool-call',
            toolCallId: 'ns-space-1',
            toolName: ' execute_tools',
            input: JSON.stringify({ name: 'file_read', args: { path: 'a.txt' } }),
          },
        ],
        finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
        usage,
        warnings: [],
      }),
    });

    const tools: ToolSet = {
      execute_tools: {
        description: 'Proxy tool',
        inputSchema: jsonSchema({ type: 'object', properties: { name: { type: 'string' }, args: { type: 'object' } } }),
        execute: async (input: unknown) => ({ ok: true, input }),
      } as ToolSet[string],
    };

    const result = buildNonStreamingAiResult({
      tools,
      callOptions: { model, prompt: 'Read a.txt' },
      generateText: (opts) => {
        capturedRepairHook = opts.experimental_repairToolCall;
        return generateText(opts as Parameters<typeof generateText>[0]);
      },
    });

    const chunks: Array<TextStreamPart<ToolSet>> = [];
    for await (const chunk of result.fullStream) {
      chunks.push(chunk as TextStreamPart<ToolSet>);
    }

    expect(capturedRepairHook).toBe(repairWhitespaceToolCall);
    expect(chunks.some((c) => c.type === 'tool-error')).toBe(false);
    expect(chunks).toContainEqual(
      expect.objectContaining({
        type: 'tool-result',
        toolCallId: 'ns-space-1',
        toolName: 'execute_tools',
        output: { ok: true, input: { name: 'file_read', args: { path: 'a.txt' } } },
      }),
    );
  });
});
