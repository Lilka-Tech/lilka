import type { TextStreamPart, ToolSet } from 'ai';
import { t as uiText } from '@/client/lilka/i18n';
import { trpcClient } from '@/client/lilka/service';
import type { ConversationStreamInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import type { ActionSurfaceChunk } from '@/server/shared/types/action-surface';
import type { CognitiveOperationChunk } from '@/server/shared/types/cognitive-operation-event';
import type { SubagentStreamEvent } from '@/server/shared/types/message-generation.type';

export {
  createStreamUiState,
  getTextDelta,
  parseStreamUiEvent,
  reduceParsedStreamUiEvent,
  reduceStreamEventState,
  reduceStreamTextDelta,
  serializePayload as serializeStreamUiPayload,
} from './stream-event-state';

export type StreamCallback = (chunk: string) => void;
export type ErrorCallback = (error: Error) => void;

export type { SubagentStreamEvent };
export type StreamEvent = TextStreamPart<ToolSet> | CognitiveOperationChunk | ActionSurfaceChunk;

export type SubagentEventCallback = (event: SubagentStreamEvent) => void;
export type StreamEventCallback = (event: StreamEvent) => void;

type ExecuteStreamInput = Omit<ConversationStreamInput, 'agentId'> & {
  agentId?: string;
  taskId?: string;
};

interface ExecuteStreamOptions {
  input: ExecuteStreamInput;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
  onSubagentEvent?: SubagentEventCallback;
  onStreamEvent?: StreamEventCallback;
}

export interface StreamController {
  cancel: () => void;
  promise?: Promise<void>;
}

function extractZodMessage(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      const first = parsed[0] as { message?: unknown; path?: unknown };
      if (typeof first?.message === 'string' && first.message.length > 0) {
        const path = Array.isArray(first.path) && first.path.length > 0 ? ` (${first.path.join('.')})` : '';
        return uiText('utils.validation.304d95', { value0: first.message, value1: path });
      }
    }
  } catch {
    /* not json */
  }
  return null;
}

function extractErrorMessage(error: unknown): string {
  if (typeof error === 'string') {
    return extractZodMessage(error) ?? error;
  }
  if (error && typeof error === 'object') {
    const e = error as Record<string, unknown> & {
      data?: { error?: { message?: string; metadata?: { raw?: string } } };
      lastError?: { data?: { error?: { message?: string; metadata?: { raw?: string } } } };
      responseBody?: string;
      message?: string;
    };
    const raw = e.data?.error?.metadata?.raw || e.lastError?.data?.error?.metadata?.raw;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed.error?.message) {
          return extractZodMessage(parsed.error.message) ?? parsed.error.message;
        }
      } catch {
        /* not json */
      }
      if (typeof raw === 'string') {
        return extractZodMessage(raw) ?? raw;
      }
    }
    const message = e.lastError?.data?.error?.message || e.data?.error?.message || e.responseBody || e.message;
    if (typeof message === 'string') {
      return extractZodMessage(message) ?? message;
    }
    return uiText('hooks.generation.error.6eef24');
  }
  return uiText('hooks.generation.error.6eef24');
}

export function executeStream({ input, onChunk, onError, onSubagentEvent, onStreamEvent }: ExecuteStreamOptions): StreamController {
  let settled = false;
  let subscription: { unsubscribe: () => void } | null = null;
  let runId: string | null = null;
  let conversationId: string | null = null;
  let eventIndex = 0;
  let cancelRequested = false;
  let pendingError: unknown = null;
  let pendingComplete = false;
  let reconnectAttempts = 0;
  const MaxReconnectAttempts = 5;

  let resolvePromise: () => void;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });

  const cleanupSubscription = () => {
    const currentSubscription = subscription;
    subscription = null;
    currentSubscription?.unsubscribe();
  };
  const settle = (notify?: () => void) => {
    if (settled) return;
    settled = true;
    try {
      notify?.();
    } finally {
      cleanupSubscription();
      resolvePromise();
    }
  };
  const finish = () => {
    settle();
  };
  const fail = (err: unknown) => {
    settle(() => {
      const msg = extractErrorMessage(err);
      const isTimeout = /timeout|aborted|network.*(closed|reset|disconnected)/i.test(msg);
      const error = new Error(isTimeout ? uiText('utils.timeout.the.connection.was.closed.6cb65f') : msg);
      onError?.(error);
    });
  };

  const controller: StreamController = {
    cancel: () => {
      if (!settled) {
        cancelRequested = true;
        if (runId) {
          void trpcClient.messageRouter.cancelConversationGeneration.mutate({ runId, ...(conversationId ? { conversationId } : {}) }).catch(() => {});
        }
        fail(new Error('Cancelled by user'));
      }
    },
  };

  if (!input.userPrompt || !input.userPrompt.trim()) {
    queueMicrotask(() => fail(new Error(uiText('hooks.empty.prompt.enter.a.message.before.sending.39aec4'))));
    (controller as unknown as { promise: Promise<void> }).promise = promise;
    return controller;
  }

  try {
    const attachSubscription = (nextRunId: string) => {
      const nextSubscription = trpcClient.messageRouter.subscribeConversationGeneration.subscribe(
        { runId: nextRunId, fromEventIndex: eventIndex },
        {
          onData: (streamPart) => {
            reconnectAttempts = 0;
            eventIndex += 1;
            if (!streamPart || typeof streamPart !== 'object') return;
            const part = streamPart as { type?: string } & Record<string, unknown>;
            if (!part.type) return;

            if (part.type === 'text-delta') {
              const p = part as { text?: string; textDelta?: string; delta?: string };
              const text = p.text ?? p.textDelta ?? p.delta ?? '';
              if (text) onChunk?.(text);
            } else if (
              part.type === 'reasoning' ||
              part.type === 'reasoning-delta' ||
              part.type === 'reasoning-start' ||
              part.type === 'reasoning-end' ||
              part.type === 'tool-call' ||
              part.type === 'tool-result' ||
              part.type === 'tool-error' ||
              part.type === 'tool-output-available' ||
              part.type === 'tool-output-error' ||
              part.type === 'tool-output-denied' ||
              part.type === 'cognitive-operation' ||
              part.type === 'action-surface' ||
              part.type === 'context-compaction-started' ||
              part.type === 'context-compaction-completed' ||
              part.type === 'context-compaction-failed'
            ) {
              onStreamEvent?.(part as unknown as StreamEvent);
            } else if (typeof part.type === 'string' && part.type.startsWith('subagent-')) {
              onSubagentEvent?.(part as unknown as SubagentStreamEvent);
            } else if (part.type === 'error') {
              fail((part as { error?: unknown }).error ?? new Error(uiText('hooks.generation.error.6eef24')));
            }
          },
          onError: (err) => {
            if (pendingComplete || settled) return;
            pendingError = err;
            void recoverSubscriptionOrFail(err);
          },
          onComplete: () => {
            if (pendingError || settled) return;
            pendingComplete = true;
            void recoverSubscriptionOrFinish();
          },
        },
      );
      if (settled) {
        nextSubscription.unsubscribe();
      } else {
        subscription = nextSubscription;
      }
    };
    const recoverSubscriptionOrFinish = async () => {
      if (await recoverActiveSubscription()) return;
      finish();
    };
    const recoverSubscriptionOrFail = async (err: unknown) => {
      if (await recoverActiveSubscription()) return;
      const message = await resolveRecoveryError(err);
      if (message) fail(new Error(message));
      else finish();
    };
    const recoverActiveSubscription = async () => {
      if (settled || cancelRequested || !runId || !conversationId) return false;
      if (reconnectAttempts >= MaxReconnectAttempts) return false;
      reconnectAttempts += 1;
      const activeRun = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId }).catch(() => null);
      if (activeRun?.runId !== runId || (activeRun.status !== 'pending' && activeRun.status !== 'running')) return false;
      attachSubscription(runId);
      pendingError = null;
      pendingComplete = false;
      return true;
    };
    const resolveRecoveryError = async (transportError?: unknown): Promise<string | null> => {
      if (!runId) return transportError ? extractErrorMessage(transportError) : null;
      const runSnapshot = await trpcClient.messageRouter.queryConversationGenerationRun.query({ runId }).catch(() => null);
      if (runSnapshot?.status === 'error' && runSnapshot.error) return runSnapshot.error;
      return transportError ? extractErrorMessage(transportError) : null;
    };

    void trpcClient.messageRouter.startConversationGeneration
      .mutate(input as ConversationStreamInput)
      .then((run) => {
        if (settled) {
          if (cancelRequested) {
            void trpcClient.messageRouter.cancelConversationGeneration
              .mutate({ runId: run.runId, ...(run.conversationId ? { conversationId: run.conversationId } : {}) })
              .catch(() => {});
          }
          return;
        }
        runId = run.runId;
        conversationId = run.conversationId;
        attachSubscription(run.runId);
      })
      .catch((err) => {
        fail(err);
      });
  } catch (err) {
    fail(err);
  }

  (controller as unknown as { promise: Promise<void> }).promise = promise;
  return controller;
}
