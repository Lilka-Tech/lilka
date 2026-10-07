import { expect, it } from 'bun:test';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { generateText, jsonSchema, Output } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import type { GenerateStreamParams } from '@/server/shared/types/message-generation.type';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';
import { chooseSurfaceLabel, chooseSurfaceResult } from './system-one-choice.harness';

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 4, text: 4, reasoning: 0 } };

it('real AI SDK drives production System 1 discovery, choices, execution and final streaming through AiAdapter', async () => {
  let calls = 0;
  const seen: unknown[] = [];
  const executed: string[] = [];
  let plannedResponse: unknown;
  const model = new MockLanguageModelV3({
    doGenerate: async (options) => {
      seen.push(options);
      calls++;
      const output = plannedResponse;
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
          inputSchema: jsonSchema({ type: 'object', properties: { content: { type: 'string' } }, required: ['content'] }),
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
  const actionChunks: unknown[] = [];
  const labels = ['Discover tools capabilities', 'Echo verified content'];
  const actionStream = new SystemOneEngineAdapter().run({
    model: 'SDK fixture',
    userMessages: ['Echo verified content'],
    defaultResponses: [],
    actionSurfaceConfig: { enabledProviders: ['tools'] },
    resolveTools: async () => ({
      echo: {
        description: 'Echo verified content',
        inputSchema: jsonSchema({ type: 'object', properties: {}, additionalProperties: false }),
        execute: async () => {
          executed.push('verified content');
          return 'verified content';
        },
      },
    }),
    choice: async (request) => {
      const label = labels.shift();
      plannedResponse = label ? chooseSurfaceLabel(request, label) : chooseSurfaceResult(request);
      const result = await generateText({
        model,
        prompt: JSON.stringify(request),
        output: Output.object({ schema: jsonSchema({ type: 'object', properties: { answers: { type: 'object' } }, required: ['answers'] }) }),
      });
      return result.output;
    },
  });
  let actionNext = await actionStream.next();
  while (!actionNext.done) {
    actionChunks.push(actionNext.value);
    actionNext = await actionStream.next();
  }
  expect(executed).toEqual(['verified content']);
  expect(calls).toBeGreaterThanOrEqual(2);
  expect(JSON.stringify(actionChunks)).toContain('action-surface');
  expect(JSON.stringify(actionChunks)).toContain('tool-result');
  expect(JSON.stringify(seen[0])).not.toContain('tools:execute:echo');
  expect(JSON.stringify(seen[1])).toContain('Echo verified content');
  const chunks: Array<{ type: string }> = [];
  const stream = adapter.generateStream({
    agent: { id: 'agent', name: 'Action fixture', systemPrompt: '' },
    userSettings: { id: 'settings', defaultTemperature: 0, defaultTimeout: 1000 },
    parsedPrompt: [{ type: 'text', text: String(actionNext.value.text) }],
    history: [],
    model: { id: 'model', name: 'SDK fixture' },
  } as unknown as GenerateStreamParams);
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value);
    next = await stream.next();
  }
  expect(next.value.text).toBe('Verified response');
  expect(chunks.some((chunk) => chunk.type === 'text-delta')).toBe(true);
});
