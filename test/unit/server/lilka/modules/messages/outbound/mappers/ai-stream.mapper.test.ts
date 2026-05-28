import { describe, expect, it } from 'bun:test';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';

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

    expect(mapper.toGenerationResult(state)).toEqual({
      text: 'hello',
      streamParts: [
        { type: 'text-delta', text: 'hel' },
        { type: 'text-delta', text: 'lo' },
        {
          type: 'finish',
          finishReason: 'stop',
          totalUsage: { inputTokens: 2, outputTokens: 3, totalTokens: 5, reasoningTokens: 1, cachedInputTokens: 0 },
          providerMetadata: { provider: { id: 'meta' } },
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
    expect(state.streamParts).toEqual([{ type: 'text-delta', id: 'fallback', text: 'fallback' }]);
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
});
