import { describe, expect, test } from 'bun:test';
import type { LanguageModelV3, LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { tool } from 'ai';
import { z } from 'zod';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const usage = { inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };

async function run(initialToolChoiceOnly: boolean, compact = false) {
  let compactions = 0;
  const calls: LanguageModelV3CallOptions[] = [];
  const effects: string[] = [];
  const model: LanguageModelV3 = {
    specificationVersion: 'v3',
    provider: 'offline',
    modelId: 'choice-test',
    supportedUrls: {},
    doGenerate: async () => {
      throw new Error('Streaming expected');
    },
    doStream: async (params) => {
      calls.push(params);
      const parts: LanguageModelV3StreamPart[] =
        calls.length === 1
          ? [
              { type: 'tool-call', toolCallId: 'selected', toolName: 'selected', input: '{}' },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: undefined },
                usage: compact ? { ...usage, inputTokens: { ...usage.inputTokens, total: 1900, noCache: 1900 } } : usage,
              },
            ]
          : [
              { type: 'text-start', id: 'answer' },
              { type: 'text-delta', id: 'answer', delta: 'Completed' },
              { type: 'text-end', id: 'answer' },
              { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage },
            ];
      return {
        stream: new ReadableStream({
          start(controller) {
            for (const part of parts) controller.enqueue(part);
            controller.close();
          },
        }),
      };
    },
  };
  const tools = Object.fromEntries(
    ['selected', 'available'].map((name) => [
      name,
      tool({
        inputSchema: z.object({}),
        execute: async () => {
          effects.push(name);
          return `${name} result`;
        },
      }),
    ]),
  );
  const mapper = new AiStreamMapper(createPinoLoggerMock() as never);
  const buildInput: Parameters<AiStreamMapper['buildStreamResult']>[0] = {
    model,
    tools,
    messages: [{ role: 'user', content: 'Complete the work' }],
    settings: {},
    toolChoice: { type: 'tool', toolName: 'selected' },
    activeTools: ['selected'],
    initialToolChoiceOnly,
    ...(compact ? { contextWindow: 2000 } : {}),
  };
  if (compact) {
    let text = '';
    const stream = mapper.streamWithCompaction({
      buildInput,
      userPrompt: 'Complete the work',
      compactionService: {
        compact: async () => {
          compactions += 1;
          return { summary: 'The selected tool already completed.', retainedSteps: [] };
        },
      } as never,
    });
    for await (const part of stream) if (part.type === 'text-delta') text += part.text;
    return { calls, effects, text, compactions };
  }
  const result = await mapper.buildStreamResult(buildInput);
  for await (const _part of result.fullStream) {
    /* Consume the actual SDK execution. */
  }
  return { calls, effects, text: await result.text, compactions };
}

describe('CRP-04/25 System 2 First initial coprocessor choice', () => {
  test('releases the closed initial decision after its result so the model can finish', async () => {
    const result = await run(true);
    expect(result.calls.map((call) => call.toolChoice)).toEqual([{ type: 'tool', toolName: 'selected' }, { type: 'auto' }]);
    expect(result.calls.map((call) => call.tools?.map((tool) => tool.name))).toEqual([['selected'], ['selected', 'available']]);
    expect(result.effects).toEqual(['selected']);
    expect(result.text).toBe('Completed');
  });

  test('preserves caller-forced tool and active-tool constraints on subsequent steps', async () => {
    const result = await run(false);
    expect(result.calls.map((call) => call.toolChoice)).toEqual([
      { type: 'tool', toolName: 'selected' },
      { type: 'tool', toolName: 'selected' },
    ]);
    expect(result.calls.map((call) => call.tools?.map((tool) => tool.name))).toEqual([['selected'], ['selected']]);
    expect(result.effects).toEqual(['selected']);
    expect(result.text).toBe('Completed');
  });
  test('does not reapply a consumed coprocessor choice when compaction restarts the SDK stream', async () => {
    const result = await run(true, true);
    expect(result.compactions).toBe(1);
    expect(result.calls.map((call) => call.toolChoice)).toEqual([{ type: 'tool', toolName: 'selected' }, { type: 'auto' }]);
    expect(result.calls.map((call) => call.tools?.map((tool) => tool.name))).toEqual([['selected'], ['selected', 'available']]);
    expect(result.effects).toEqual(['selected']);
    expect(result.text).toBe('Completed');
  });

  test('retains explicit caller constraints when compaction restarts the SDK stream', async () => {
    const result = await run(false, true);
    expect(result.compactions).toBe(1);
    expect(result.calls.map((call) => call.toolChoice)).toEqual([
      { type: 'tool', toolName: 'selected' },
      { type: 'tool', toolName: 'selected' },
    ]);
    expect(result.calls.map((call) => call.tools?.map((tool) => tool.name))).toEqual([['selected'], ['selected']]);
  });
});
