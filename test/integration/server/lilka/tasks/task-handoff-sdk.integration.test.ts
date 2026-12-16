import { expect, it } from 'bun:test';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { tool } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { z } from 'zod';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';

for (const rejectedFirst of [false, true]) {
  it(`real SDK ends after acknowledged handoff (initial rejection=${rejectedFirst})`, async () => {
    let modelCalls = 0;
    let toolCalls = 0;
    const expectedCalls = rejectedFirst ? 2 : 1;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        modelCalls++;
        if (modelCalls > expectedCalls) throw new Error('Unexpected model call after accepted handoff');
        return {
          stream: new ReadableStream<LanguageModelV3StreamPart>({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({ type: 'tool-call', toolCallId: `route-${modelCalls}`, toolName: 'send_task', input: '{}' });
              controller.enqueue({
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage: {
                  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 10, text: 10, reasoning: 0 },
                },
              });
              controller.close();
            },
          }),
        };
      },
    });
    const mapper = new AiStreamMapper();
    const result = await mapper.buildStreamResult({
      model,
      settings: { maxRetries: 0 },
      messages: [{ role: 'user', content: 'Synthetic handoff fixture' }],
      tools: {
        send_task: tool({
          inputSchema: z.object({}),
          execute: async () => {
            toolCalls++;
            return { success: !rejectedFirst || toolCalls > 1 };
          },
        }),
      },
    });
    const outcomes: boolean[] = [];
    for await (const part of result.fullStream) {
      if (part.type === 'error') throw part.error;
      if (part.type === 'tool-result') outcomes.push((part.output as { success: boolean }).success);
    }
    expect(modelCalls).toBe(expectedCalls);
    expect(toolCalls).toBe(expectedCalls);
    expect(outcomes).toEqual(rejectedFirst ? [false, true] : [true]);
  });
}
