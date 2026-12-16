import { describe, expect, it } from 'bun:test';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';

describe('captureConversationTraceContext modelCallId linkage', () => {
  it('passes modelCallId to captureConversationContext from explicit arg or requestMetadata.modelCallId', async () => {
    const captured: Array<{ traceId: string; input: { modelCallId?: string | null; context: unknown } }> = [];
    const instance = Object.create(GenerateConversationStreamUseCase.prototype) as {
      executionTraces: {
        captureConversationContext: (traceId: string, input: { modelCallId?: string | null; context: unknown }) => Promise<void>;
      };
      captureConversationTraceContext: (
        traceId: string | undefined,
        contextSnapshot: Record<string, unknown>,
        input: Record<string, unknown>,
        memoryContext: unknown,
        knowledgeContext: string,
        resolvedPrompt: { originalPrompt: string; prompt: string },
        explicitModelCallId?: string | null,
      ) => Promise<void>;
    };
    instance.executionTraces = {
      captureConversationContext: async (traceId, input) => {
        captured.push({ traceId, input });
      },
    };

    await instance.captureConversationTraceContext(
      'trace-1',
      {
        modelInput: { systemPrompt: 'Sys', messages: [{ role: 'user', content: 'Hi' }] },
        requestMetadata: { modelCallId: 'call-from-meta' },
      },
      {},
      {},
      '',
      { originalPrompt: 'Hi', prompt: 'Hi' },
    );

    await instance.captureConversationTraceContext(
      'trace-1',
      { modelInput: { systemPrompt: 'Sys 2', messages: [] }, requestMetadata: {} },
      {},
      {},
      '',
      { originalPrompt: 'Hi 2', prompt: 'Hi 2' },
      'call-explicit',
    );

    expect(captured).toHaveLength(2);
    expect(captured[0]?.input.modelCallId).toBe('call-from-meta');
    expect(captured[1]?.input.modelCallId).toBe('call-explicit');
  });
});
