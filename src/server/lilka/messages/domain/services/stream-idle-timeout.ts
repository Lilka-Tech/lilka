import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

/** Faster stall detection before the first SSE chunk arrives on cloud providers while allowing deep reasoning bursts. */
export const DEFAULT_CLOUD_FIRST_CHUNK_TIMEOUT_MS = 120_000;

const LOCAL_OR_BUFFERED_PROVIDER_RE = /(?:^|[-_\s])(?:lmstudio|ollama|local|llamacpp|llama\.cpp|vllm|mlx|m5-?hub|acp)(?:$|[-_\s])/i;

const PRIVATE_IPV4_RE = /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

function isLoopbackBaseUrl(baseUrl: string | null | undefined): boolean {
  if (!baseUrl?.trim()) return false;
  try {
    const host = new URL(baseUrl.trim()).hostname.toLowerCase();
    return (
      host === '127.0.0.1' ||
      host === 'localhost' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      PRIVATE_IPV4_RE.test(host) ||
      !host.includes('.')
    );
  } catch {
    return false;
  }
}

/** Buffered router rounds may legitimately be quiet until candidate evaluation completes. */
export function routerStreamIdleTimeout(defaultTimeoutMs: number, config?: CustomModelRouterConfig | null): number {
  if (!config) return defaultTimeoutMs;
  const roundMs = config.timeoutMs + config.decisionTimeoutMs + (config.mode === 'select' ? 0 : config.timeoutMs);
  return Math.max(defaultTimeoutMs, roundMs + 5000);
}

/**
 * Resolves the idle deadline while waiting for the first stream chunk.
 * Cloud SSE providers cap first-chunk wait at 120s on dead/stalled sockets so
 * retry/fallback can recover, whereas local models, buffered routers, and
 * non-streaming fallbacks keep the full timeout window.
 */
export function isLocalOrLoopbackProvider(options?: { providerName?: string | null; baseUrl?: string | null }): boolean {
  if (isLoopbackBaseUrl(options?.baseUrl)) return true;
  const providerName = options?.providerName?.trim();
  return Boolean(providerName && LOCAL_OR_BUFFERED_PROVIDER_RE.test(providerName));
}

export function resolveFirstChunkTimeoutMs(
  defaultTimeoutMs: number,
  options?: { providerName?: string | null; baseUrl?: string | null; routerConfig?: CustomModelRouterConfig | null; preferNonStreaming?: boolean },
): number {
  if (!Number.isFinite(defaultTimeoutMs) || defaultTimeoutMs <= 0) return defaultTimeoutMs;
  if (options?.preferNonStreaming || options?.routerConfig) return defaultTimeoutMs;
  if (isLocalOrLoopbackProvider(options)) return defaultTimeoutMs;
  return Math.min(defaultTimeoutMs, DEFAULT_CLOUD_FIRST_CHUNK_TIMEOUT_MS);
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

const STEP_BOUNDARY_CHUNK_TYPES = new Set<MessageStreamChunk['type']>(['tool-result', 'tool-error', 'finish-step']);

export async function* withStreamIdleTimeout(
  stream: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>,
  options: {
    backend: string;
    timeoutMs: number;
    firstChunkTimeoutMs?: number;
    onTimeout?: (error: StreamIdleTimeoutError) => void;
    isPaused?: () => boolean;
  },
): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
  let lastEventAt: Date | null = null;
  let awaitingStepFirstChunk = true;
  let completed = false;
  try {
    while (true) {
      const phase: StreamIdlePhase = lastEventAt ? 'waiting_next_chunk' : 'waiting_first_chunk';
      const activeTimeoutMs = awaitingStepFirstChunk ? (options.firstChunkTimeoutMs ?? options.timeoutMs) : options.timeoutMs;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const timeoutResult = new Promise<never>((_, reject) => {
        const schedule = () => {
          timeout = setTimeout(() => {
            if (options.isPaused?.()) {
              schedule();
              return;
            }
            const error = new StreamIdleTimeoutError(options.backend, activeTimeoutMs, phase, lastEventAt);
            reject(error);
            options.onTimeout?.(error);
          }, activeTimeoutMs);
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
        const isPreliminaryResult = next.value.type === 'tool-result' && next.value.preliminary === true;
        awaitingStepFirstChunk = !isPreliminaryResult && STEP_BOUNDARY_CHUNK_TYPES.has(next.value.type);
        yield next.value;
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }
  } finally {
    if (!completed) void stream.return?.(undefined as never).catch(() => undefined);
  }
}
