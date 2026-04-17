import type { TextStreamPart, ToolSet } from 'ai';
import { trpcClient } from '@/client/lilka/service';
import type { AppStreamToolApprovalRequest, SubagentStreamEvent } from '@/server/lilka/messages/domain/types/stream-events';
import type { StreamInput } from '@/server/lilka/messages/domain/types/stream-input.type';

export type StreamCallback = (chunk: string) => void;
export type ErrorCallback = (error: Error) => void;

export type { SubagentStreamEvent };
export type StreamEvent = TextStreamPart<ToolSet>;
export type ToolApprovalRequestEvent = AppStreamToolApprovalRequest;

export type SubagentEventCallback = (event: SubagentStreamEvent) => void;
export type StreamEventCallback = (event: StreamEvent) => void;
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
        if (parsed.error?.message) return parsed.error.message;
      } catch {
        /* not json */
      }
      if (typeof raw === 'string') return raw;
    }
    return e.lastError?.data?.error?.message || e.data?.error?.message || e.responseBody || e.message || 'Erro na geração';
  }
  return 'Erro na geração';
}

export function executeStream({ input, onChunk, onError, onSubagentEvent, onStreamEvent, onToolApprovalRequest }: ExecuteStreamOptions): Promise<void> {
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

          if (part.type === 'text-delta') {
            // Server chunk handlers normalise to `textDelta` (legacy shape);
            // raw pass-through from the AI SDK emits `text`. Accept either so
            // either code path produces user-visible output.
            const p = part as { text?: string; textDelta?: string; delta?: string };
            const text = p.text ?? p.textDelta ?? p.delta ?? '';
            if (text) onChunk?.(text);
          } else if (
            part.type === 'reasoning-delta' ||
            part.type === 'reasoning-start' ||
            part.type === 'reasoning-end' ||
            part.type === 'tool-call' ||
            part.type === 'tool-result'
          ) {
            onStreamEvent?.(part as unknown as StreamEvent);
          } else if (part.type === 'tool-approval-request') {
            onToolApprovalRequest?.(part as unknown as AppStreamToolApprovalRequest);
          } else if (typeof part.type === 'string' && part.type.startsWith('subagent-')) {
            onSubagentEvent?.(part as unknown as SubagentStreamEvent);
          } else if (part.type === 'error') {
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
