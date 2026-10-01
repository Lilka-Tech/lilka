import { expect, it } from 'bun:test';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV3 } from 'ai/test';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import type { GenerateStreamParams } from '@/server/shared/types/message-generation.type';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 4, text: 4, reasoning: 0 } };

it('real AI SDK drives mandatory discovery, choice, generated content, execution and streamed inspection through AiAdapter', async () => {
  let calls = 0;
  const seen: unknown[] = [];
  const executed: string[] = [];
  const model = new MockLanguageModelV3({
    doGenerate: async (options) => {
      seen.push(options);
      const outputs = [{ choice: 'tools:search' }, { choice: 'tools:execute:echo' }, { content: 'verified content' }, { choice: 'finish' }];
      const output = outputs[calls++];
      if (!output) throw new Error('Unexpected decision/generation request');
      return { content: [{ type: 'text', text: JSON.stringify(output) }], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] };
    },
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV3StreamPart>({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] });
          controller.enqueue({ type: 'text-start', id: 'response' });
          controller.enqueue({ type: 'text-delta', id: 'response', delta: 'Verified response' });
          controller.enqueue({ type: 'text-end', id: 'response' });
          controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
          controller.close();
        },
      }),
    }),
  });
  const logger = createPinoLoggerMock();
  const adapter = new AiAdapter(
    logger as never,
    { getModelInstance: () => model, getModelInstanceAsync: async () => model } as never,
    {
      buildToolSet: () => ({
        echo: {
          description: 'Echo content',
          inputSchema: { type: 'object', properties: { content: { type: 'string' } }, required: ['content'] },
          execute: async ({ content }: { content: string }) => {
            executed.push(content);
            return { content };
          },
        },
      }),
    } as never,
    {} as never,
    {} as never,
    new AiStreamMapper(),
    new ConversationHistoryWindowService({ lilkaAiHistoryMaxMessages: 40, lilkaAiHistoryContextReserveTokens: 1024 } as never, logger as never),
    new AiStreamLogRedactorService(),
    { resolve: async () => ({ skills: [], mcpIds: [], toolPermissions: [] }) } as never,
    {} as never,
  );
  const chunks: Array<{ type: string; payload?: { phase: string } }> = [];
  const stream = adapter.generateStream({
    agent: {
      id: 'agent',
      name: 'Action fixture',
      systemPrompt: '',
      actionSurface: { maxActions: 8, maxSteps: 6, providerTimeoutMs: 1000, enabledProviders: ['tools'] },
    },
    userSettings: { id: 'settings', defaultTemperature: 0, defaultTimeout: 1000 },
    parsedPrompt: [{ type: 'text', text: 'Echo verified content' }],
    history: [],
    model: { id: 'model', name: 'SDK fixture' },
  } as unknown as GenerateStreamParams);
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value as (typeof chunks)[number]);
    next = await stream.next();
  }
  expect(executed).toEqual(['verified content']);
  expect(calls).toBe(4);
  expect(next.value.text).toBe('Verified response');
  expect(chunks.filter((chunk) => chunk.type === 'action-surface').map((chunk) => chunk.payload?.phase)).toContain('discovery');
  expect(chunks.filter((chunk) => chunk.type === 'action-surface').map((chunk) => chunk.payload?.phase)).toContain('generate');
  expect(chunks.some((chunk) => chunk.type === 'tool-result')).toBe(true);
  expect(JSON.stringify(seen[0])).not.toContain('tools:execute:echo');
  expect(JSON.stringify(seen[1])).toContain('tools:execute:echo');
});
