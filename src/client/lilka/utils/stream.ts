import { trpcClient } from '@/client/lilka/service';
import { StreamTextHelper } from '@/server/lilka/messages/domain/helpers/stream-text.helper';
import type {
  AppStreamEvent,
  AppStreamToolApprovalRequest,
  SharedSubagentStreamEvent,
} from '@/server/lilka/messages/domain/types/stream-events';
import type { StreamInput } from '@/server/lilka/messages/domain/types/stream-input.type';

const getStreamText = StreamTextHelper.getStreamText;

export type StreamCallback = (chunk: string) => void;
export type ErrorCallback = (error: Error) => void;

export type SubagentStreamEvent = SharedSubagentStreamEvent;
export type StreamEvent = AppStreamEvent;
export type ToolApprovalRequestEvent = AppStreamToolApprovalRequest;

export type SubagentEventCallback = (event: SharedSubagentStreamEvent) => void;
export type StreamEventCallback = (event: AppStreamEvent) => void;
export type ToolApprovalCallback = (event: AppStreamToolApprovalRequest) => void;

interface ExecuteStreamOptions {
  input: StreamInput;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
  onSubagentEvent?: SubagentEventCallback;
  onStreamEvent?: StreamEventCallback;
  onToolApprovalRequest?: ToolApprovalCallback;
}

function extractErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const e = error as Record<string, any>;
    const raw = e.data?.error?.metadata?.raw || e.lastError?.data?.error?.metadata?.raw;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed.error?.message) return parsed.error.message;
      } catch {
        /* not json */
      }
      if (typeof raw === 'string') return raw;
    }
    return (
      e.lastError?.data?.error?.message ||
      e.data?.error?.message ||
      e.responseBody ||
      e.message ||
      'Erro na geração'
    );
  }
  return 'Erro na geração';
}

/**
 * Subscribes to the `messageRouter.stream` tRPC subscription and dispatches
 * each emitted event to the appropriate callback. Returns a Promise that
 * resolves when the stream completes or rejects on error (after invoking
 * `onError`), preserving the legacy `await executeStream(...)` contract.
 */
export function executeStream({
  input,
  onChunk,
  onError,
  onSubagentEvent,
  onStreamEvent,
  onToolApprovalRequest,
}: ExecuteStreamOptions): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      const msg = extractErrorMessage(err);
      const isTimeout = /timeout|aborted|network.*(closed|reset|disconnected)/i.test(msg);
      const error = new Error(isTimeout ? 'Timeout: a conexão foi encerrada.' : msg);
      onError?.(error);
      resolve();
    };

    try {
      const subscription = trpcClient.messageRouter.stream.subscribe(input, {
        onData: (streamPart) => {
          if (!streamPart || typeof streamPart !== 'object') return;
          const part = streamPart as { type?: string } & Record<string, unknown>;
          if (!part.type) return;

          // Text delta
          if (part.type === 'text-delta') {
            const text = getStreamText(part as Parameters<typeof getStreamText>[0]);
            if (text) onChunk?.(text);
          }
          // Reasoning
          else if (part.type === 'reasoning-delta') {
            const text = getStreamText(part as Parameters<typeof getStreamText>[0]);
            onStreamEvent?.({ type: 'reasoning-delta', text });
          } else if (part.type === 'reasoning-start') {
            onStreamEvent?.({ type: 'reasoning-start' });
          } else if (part.type === 'reasoning-end') {
            onStreamEvent?.({ type: 'reasoning-end' });
          }
          // Tool events
          else if (part.type === 'tool-call') {
            onStreamEvent?.({
              type: 'tool-call',
              toolName: part.toolName as string,
              args: part.args,
            });
          } else if (part.type === 'tool-result') {
            onStreamEvent?.({
              type: 'tool-result',
              toolName: part.toolName as string,
              result: part.result,
            });
          }
          // Tool approval request
          else if (part.type === 'tool-approval-request') {
            onToolApprovalRequest?.(part as unknown as AppStreamToolApprovalRequest);
          }
          // Subagent events
          else if (typeof part.type === 'string' && part.type.startsWith('subagent-')) {
            onSubagentEvent?.(part as unknown as SharedSubagentStreamEvent);
          }
          // Stream error
          else if (part.type === 'error') {
            fail((part as { error?: unknown }).error ?? new Error('Erro na geração'));
            subscription.unsubscribe();
          }
        },
        onError: (err) => {
          fail(err);
        },
        onComplete: () => {
          finish();
        },
      });
    } catch (err) {
      fail(err);
    }
  });
}
