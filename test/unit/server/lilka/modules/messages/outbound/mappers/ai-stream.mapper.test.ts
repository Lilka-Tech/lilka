import { describe, expect, it } from 'bun:test';
import { AiContextBudgetExceededError, AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';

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
    const messages = await mapper.buildCompactedMessages(
      'summary',
      [
        { type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: { path: 'a.ts' } },
        { type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: 'ok' },
        { type: 'tool-result', toolCallId: 'orphan', toolName: 'read_file', output: 'ignored' },
      ] as any,
      'continue',
    );

    expect(messages).toEqual([
      { role: 'assistant', content: '[CONTEXT CHECKPOINT]\nsummary' },
      { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'read_file', input: { path: 'a.ts' } }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call-1', toolName: 'read_file', output: { type: 'text', value: 'ok' } }] },
      { role: 'user', content: 'continue' },
    ]);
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
});
