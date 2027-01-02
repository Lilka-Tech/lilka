import { describe, expect, test } from 'bun:test';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import {
  DEFAULT_CLOUD_FIRST_CHUNK_TIMEOUT_MS,
  resolveFirstChunkTimeoutMs,
  StreamIdleTimeoutError,
  withStreamIdleTimeout,
} from '@/server/lilka/messages/domain/services/stream-idle-timeout';
import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';

async function drain(stream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>) {
  const chunks: MessageStreamChunk[] = [];
  while (true) {
    const next = await stream.next();
    if (next.done) return { chunks, result: next.value };
    chunks.push(next.value);
  }
}

describe('withStreamIdleTimeout', () => {
  test('times out while waiting for the first chunk and closes the source', async () => {
    let closed = false;
    const controller = new AbortController();
    async function* source(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
      try {
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(resolve, 100);
          controller.signal.addEventListener('abort', () => {
            clearTimeout(timeout);
            reject(controller.signal.reason);
          });
        });
        yield { type: 'text-delta', text: 'late' };
        return { text: 'late', streamParts: [] };
      } finally {
        closed = true;
      }
    }

    const error = await drain(withStreamIdleTimeout(source(), { backend: 'zen', timeoutMs: 10, onTimeout: () => controller.abort(new Error('idle')) })).catch(
      (reason) => reason,
    );
    expect(error).toBeInstanceOf(StreamIdleTimeoutError);
    expect(error.phase).toBe('waiting_first_chunk');
    expect(closed).toBe(true);
  });

  test('resets the idle deadline after every chunk instead of enforcing total duration', async () => {
    async function* source(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
      for (const text of ['a', 'b', 'c']) {
        await new Promise((resolve) => setTimeout(resolve, 8));
        yield { type: 'text-delta', text };
      }
      return { text: 'abc', streamParts: [] };
    }

    const output = await drain(withStreamIdleTimeout(source(), { backend: 'local', timeoutMs: 15 }));
    expect(output.result.text).toBe('abc');
    expect(output.chunks).toHaveLength(3);
  });

  test('does not time out while the stream is paused waiting for user input', async () => {
    let paused = true;
    async function* source(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
      yield { type: 'text-delta', text: 'waiting' };
      await new Promise((resolve) => setTimeout(resolve, 40));
      paused = false;
      yield { type: 'text-delta', text: 'done' };
      return { text: 'waitingdone', streamParts: [] };
    }

    const output = await drain(withStreamIdleTimeout(source(), { backend: 'acp', timeoutMs: 15, isPaused: () => paused }));
    expect(output.result.text).toBe('waitingdone');
    expect(output.chunks).toHaveLength(2);
  });

  test('reports waiting_next_chunk after a partial response stalls', async () => {
    async function* source(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
      yield { type: 'reasoning-delta', text: 'thinking' };
      await new Promise((resolve) => setTimeout(resolve, 100));
      return { text: '', streamParts: [] };
    }

    const error = await drain(withStreamIdleTimeout(source(), { backend: 'zen', timeoutMs: 10 })).catch((reason) => reason);
    expect(error).toBeInstanceOf(StreamIdleTimeoutError);
    expect(error.phase).toBe('waiting_next_chunk');
    expect(error.lastEventAt).toBeInstanceOf(Date);
  });

  test('enforces tighter firstChunkTimeoutMs before the first chunk while keeping timeoutMs for subsequent chunks', async () => {
    async function* slowFirstChunk(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { text: 'late', streamParts: [] };
    }

    const firstErr = await drain(withStreamIdleTimeout(slowFirstChunk(), { backend: 'google', timeoutMs: 120, firstChunkTimeoutMs: 15 })).catch(
      (reason) => reason,
    );
    expect(firstErr).toBeInstanceOf(StreamIdleTimeoutError);
    expect(firstErr.phase).toBe('waiting_first_chunk');
    expect(firstErr.timeoutMs).toBe(15);

    async function* fastFirstSlowSecond(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
      yield { type: 'text-delta', text: 'first' };
      await new Promise((resolve) => setTimeout(resolve, 35));
      yield { type: 'text-delta', text: '-second' };
      return { text: 'first-second', streamParts: [] };
    }

    const ok = await drain(withStreamIdleTimeout(fastFirstSlowSecond(), { backend: 'google', timeoutMs: 120, firstChunkTimeoutMs: 15 }));
    expect(ok.result.text).toBe('first-second');
  });

  test('re-arms firstChunkTimeoutMs after tool-result and finish-step boundaries for subsequent steps', async () => {
    async function* stalledStepTwo(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
      yield { type: 'tool-call', toolCallId: 'c1', toolName: 'execute', input: {} };
      yield { type: 'tool-result', toolCallId: 'c1', toolName: 'execute', output: { ok: true } };
      yield { type: 'finish-step', finishReason: 'tool-calls' };
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { text: 'late', streamParts: [] };
    }

    const err = await drain(withStreamIdleTimeout(stalledStepTwo(), { backend: 'google', timeoutMs: 120, firstChunkTimeoutMs: 15 })).catch((reason) => reason);
    expect(err).toBeInstanceOf(StreamIdleTimeoutError);
    expect(err.timeoutMs).toBe(15);
    expect(err.phase).toBe('waiting_next_chunk');
  });

  test('resolveFirstChunkTimeoutMs caps cloud SSE providers at 120s while keeping full timeout for local, router, and non-streaming fallback', () => {
    expect(DEFAULT_CLOUD_FIRST_CHUNK_TIMEOUT_MS).toBe(120_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'google' })).toBe(DEFAULT_CLOUD_FIRST_CHUNK_TIMEOUT_MS);
    expect(resolveFirstChunkTimeoutMs(120_000, { providerName: 'google' })).toBe(120_000);
    expect(resolveFirstChunkTimeoutMs(30_000, { providerName: 'google' })).toBe(30_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'lmstudio' })).toBe(300_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'ollama' })).toBe(300_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'acp' })).toBe(300_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'm5-hub' })).toBe(300_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'custom-gateway', baseUrl: 'http://127.0.0.1:18080/v1' })).toBe(300_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'custom-gateway', baseUrl: 'http://localhost:11434/v1' })).toBe(300_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'custom-gateway', baseUrl: 'http://192.168.250.2:18080/v1' })).toBe(300_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'custom-gateway', baseUrl: 'http://mac-ia:18080/v1' })).toBe(300_000);
    expect(resolveFirstChunkTimeoutMs(300_000, { providerName: 'google', preferNonStreaming: true })).toBe(300_000);
    expect(
      resolveFirstChunkTimeoutMs(300_000, {
        providerName: 'google',
        routerConfig: { timeoutMs: 50_000, decisionTimeoutMs: 10_000, mode: 'select' } as CustomModelRouterConfig,
      }),
    ).toBe(300_000);
  });

  test('keeps idle timeout paused across preliminary streaming tool-result progress chunks until terminal result', async () => {
    const tracker = new StreamIdlePauseTracker();
    const runId = '00000000-0000-4000-8000-000000000099' as UUID;

    async function* streamingLineTool(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
      const startChunk: MessageStreamChunk = { type: 'tool-call', toolCallId: 'line-1', toolName: 'execute_tool', input: { name: 'create_task' } };
      tracker.observeStreamChunk(runId, startChunk);
      yield startChunk;

      const progressChunk: MessageStreamChunk = {
        type: 'tool-result',
        toolCallId: 'line-1',
        toolName: 'execute_tool',
        output: { entity: 'line_run', action: 'progress', status: 'running' },
        preliminary: true,
      };
      tracker.observeStreamChunk(runId, progressChunk);
      expect(tracker.isPaused(runId)).toBe(true);
      yield progressChunk;

      await new Promise((resolve) => setTimeout(resolve, 60));

      const finalChunk: MessageStreamChunk = {
        type: 'tool-result',
        toolCallId: 'line-1',
        toolName: 'execute_tool',
        output: { entity: 'line_run', action: 'finished', status: 'completed' },
      };
      tracker.observeStreamChunk(runId, finalChunk);
      expect(tracker.isPaused(runId)).toBe(false);
      yield finalChunk;

      return { text: 'done', streamParts: [] };
    }

    const ok = await drain(
      withStreamIdleTimeout(streamingLineTool(), {
        backend: 'google',
        timeoutMs: 25,
        firstChunkTimeoutMs: 15,
        isPaused: () => tracker.isPaused(runId),
      }),
    );
    expect(ok.result.text).toBe('done');
  });
});
