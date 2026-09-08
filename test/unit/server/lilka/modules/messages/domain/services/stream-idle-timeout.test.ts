import { describe, expect, test } from 'bun:test';
import { StreamIdleTimeoutError, withStreamIdleTimeout } from '@/server/lilka/messages/domain/services/stream-idle-timeout';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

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
});
