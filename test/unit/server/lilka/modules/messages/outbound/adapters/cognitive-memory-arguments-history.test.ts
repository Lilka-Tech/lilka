import { expect, it } from 'bun:test';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { MockLanguageModelV3 } from 'ai/test';
import { z } from 'zod';
import { A2uiMessageValidationService } from '@/server/lilka/messages/domain/services/a2ui-message-validation.service';
import { A2uiResponseStreamService } from '@/server/lilka/messages/domain/services/a2ui-response-stream.service';
import { ConversationHistoryWindowService } from '@/server/lilka/messages/domain/services/conversation-history-window.service';
import { AiAdapter } from '@/server/lilka/messages/outbound/adapters/ai.adapter';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';
import { AiStreamLogRedactorService } from '@/server/lilka/messages/outbound/services/ai-stream-log-redactor.service';
import type { GenerateStreamParams } from '@/server/shared/types/message-generation.type';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 4, text: 4, reasoning: 0 } };

for (const failWriter of [false, true])
  it(`CRU-18/26 authoritative generated memory arguments reach one call and durable provenance (writer failure=${failWriter})`, async () => {
    let calls = 0;
    const seen: unknown[] = [];
    const executed: string[] = [];
    const model = new MockLanguageModelV3({
      doStream: async (options) => {
        seen.push(options);
        const current = calls++;
        return {
          stream: new ReadableStream<LanguageModelV3StreamPart>({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (current === 0) {
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: 'memory-call',
                  toolName: 'write_operational_memory',
                  input: JSON.stringify({ content: 'approved memory' }),
                });
                controller.enqueue({ type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool-calls' }, usage });
                controller.close();
                return;
              }
              controller.enqueue({ type: 'text-start', id: 'response' });
              controller.enqueue({ type: 'text-delta', id: 'response', delta: 'Verified response' });
              controller.enqueue({ type: 'text-end', id: 'response' });
              controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage });
              controller.close();
            },
          }),
        };
      },
    });
    const logger = createPinoLoggerMock();
    const adapter = new AiAdapter(
      logger as never,
      { getModelInstance: () => model, getModelInstanceAsync: async () => model } as never,
      {
        buildToolSet: () => ({
          write_operational_memory: {
            description: 'Echo content',
            inputSchema: z.object({ content: z.string() }),
            execute: async ({ content }: { content: string }) => {
              executed.push(content);
              if (failWriter) throw new Error('writer failed');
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
      new A2uiResponseStreamService(new A2uiMessageValidationService()),
    );
    const chunks: Array<{ type: string; payload?: { phase: string }; input?: unknown; toolCallId?: string; toolName?: string }> = [];
    const stream = adapter.generateStream({
      agent: {
        id: 'agent',
        name: 'Action fixture',
        systemPrompt: '',
        actionSurface: { maxActions: 8, maxSteps: 6, providerTimeoutMs: 1000, enabledProviders: ['tools'] },
      },
      userSettings: { id: 'settings', defaultTemperature: 0, defaultTimeout: 1000 },
      parsedPrompt: [{ type: 'text', text: 'Echo approved memory' }],
      history: [],
      model: { id: 'model', name: 'SDK fixture' },
    } as unknown as GenerateStreamParams);
    let next = await stream.next();
    while (!next.done) {
      chunks.push(next.value as (typeof chunks)[number]);
      next = await stream.next();
    }
    expect(executed).toEqual(['approved memory']);
    expect(calls).toBe(2);
    if (!failWriter) expect(next.value.text).toBe('Verified response');
    expect(chunks.some((chunk) => chunk.type === 'action-surface')).toBe(false);
    const callsInStream = chunks.filter((chunk) => chunk.type === 'tool-call' && chunk.toolName === 'write_operational_memory');
    expect(callsInStream).toHaveLength(1);
    expect(callsInStream[0].input).toEqual({ content: 'approved memory' });
    const durableCalls = next.value.streamParts.filter((part) => part.type === 'tool-call' && part.toolName === 'write_operational_memory');
    expect(durableCalls).toHaveLength(1);
    expect(durableCalls[0].input).toEqual(callsInStream[0].input);
    expect(durableCalls[0].toolCallId).toBe(callsInStream[0].toolCallId);
    expect(chunks.some((chunk) => chunk.type === (failWriter ? 'tool-error' : 'tool-result'))).toBe(true);

    expect(JSON.stringify(seen[0])).toContain('write_operational_memory');
    expect(JSON.stringify(seen[1])).toContain('approved memory');
  });
