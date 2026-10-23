import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

/** Buffered router rounds may legitimately be quiet until candidate evaluation completes. */
export function routerStreamIdleTimeout(defaultTimeoutMs: number, config?: CustomModelRouterConfig | null): number {
  if (!config) return defaultTimeoutMs;
  const roundMs = config.timeoutMs + config.decisionTimeoutMs + (config.mode === 'select' ? 0 : config.timeoutMs);
  return Math.max(defaultTimeoutMs, roundMs + 5000);
}

export type StreamIdlePhase = 'waiting_first_chunk' | 'waiting_next_chunk';

export class StreamIdleTimeoutError extends Error {
  readonly code = 'stream_idle_timeout' as const;

  constructor(
    readonly backend: string,
    readonly timeoutMs: number,
    readonly phase: StreamIdlePhase,
    readonly lastEventAt: Date | null,
  ) {
    super(`O provider ${backend} ficou ${Math.round(timeoutMs / 1000)} segundos sem responder`);
    this.name = 'StreamIdleTimeoutError';
  }
}

export async function* withStreamIdleTimeout(
  stream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>,
  options: { backend: string; timeoutMs: number; onTimeout?: (error: StreamIdleTimeoutError) => void; isPaused?: () => boolean },
): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
  let lastEventAt: Date | null = null;
  let completed = false;
  try {
    while (true) {
      const phase: StreamIdlePhase = lastEventAt ? 'waiting_next_chunk' : 'waiting_first_chunk';
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const timeoutResult = new Promise<never>((_, reject) => {
        const schedule = () => {
          timeout = setTimeout(() => {
            if (options.isPaused?.()) {
              schedule();
              return;
            }
            const error = new StreamIdleTimeoutError(options.backend, options.timeoutMs, phase, lastEventAt);
            reject(error);
            options.onTimeout?.(error);
          }, options.timeoutMs);
        };
        schedule();
      });
      try {
        const next = await Promise.race([stream.next(), timeoutResult]);
        if (next.done) {
          completed = true;
          return next.value;
        }
        lastEventAt = new Date();
        yield next.value;
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }
  } finally {
    if (!completed) void stream.return?.(undefined as never).catch(() => undefined);
  }
}
