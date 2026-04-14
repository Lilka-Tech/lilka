import type { AppStreamEvent, AppStreamToolApprovalRequest, SharedSubagentStreamEvent } from '@/server/lilka/messages/domain/types/stream-events';
import { StreamTextHelper } from '@/server/lilka/messages/domain/helpers/stream-text.helper';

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
  trpcUrl: string;
  procedure: string;
  input: Record<string, unknown>;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
  onSubagentEvent?: SubagentEventCallback;
  onStreamEvent?: StreamEventCallback;
  onToolApprovalRequest?: ToolApprovalCallback;
}

function parseSSEData(line: string): string | null {
  if (line.startsWith('data: ')) {
    return line.slice(6);
  }
  return null;
}

function extractErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const e = error as Record<string, any>;
    const raw = e.data?.error?.metadata?.raw
      || e.lastError?.data?.error?.metadata?.raw;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed.error?.message) return parsed.error.message;
      } catch { /* not json */ }
      if (typeof raw === 'string') return raw;
    }
    return e.lastError?.data?.error?.message
      || e.data?.error?.message
      || e.responseBody
      || e.message
      || 'Erro na geração';
  }
  return 'Erro na geração';
}

export async function executeStream({
  trpcUrl,
  procedure,
  input,
  onChunk,
  onError,
  onSubagentEvent,
  onStreamEvent,
  onToolApprovalRequest,
}: ExecuteStreamOptions): Promise<void> {
  const params = new URLSearchParams({
    input: JSON.stringify(input),
  });

  let response: Response;

  try {
    response = await fetch(`${trpcUrl}/${procedure}?${params}`, {
      method: 'GET',
      headers: { Accept: 'text/event-stream' },
    });
  } catch (err) {
    const error = err instanceof Error ? err : new Error('Erro de conexão');
    onError?.(error);
    return;
  }

  if (!response.ok) {
    onError?.(new Error(`Erro do servidor (${response.status})`));
    return;
  }

  const reader = response.body?.getReader();
  const decoder = new TextDecoder();

  if (!reader) {
    onError?.(new Error('Stream não disponível'));
    return;
  }

  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();

        if (trimmed.startsWith('event: serialized-error')) {
          continue;
        }

        const data = parseSSEData(trimmed);
        if (!data) continue;

        try {
          const parsed = JSON.parse(data);

          // tRPC serialized error
          if (parsed.message && parsed.code !== undefined) {
            onError?.(new Error(parsed.message));
            return;
          }

          // Resolve stream part: either wrapped in tRPC envelope or raw
          const streamPart = parsed.result?.type === 'data' && parsed.result?.data
            ? parsed.result.data
            : parsed;

          if (!streamPart.type) continue;

          // Text delta
          if (streamPart.type === 'text-delta') {
            const text = getStreamText(streamPart);
            if (text) onChunk?.(text);
          }
          // Reasoning
          else if (streamPart.type === 'reasoning-delta') {
            const text = getStreamText(streamPart);
            onStreamEvent?.({ type: 'reasoning-delta', text });
          }
          else if (streamPart.type === 'reasoning-start') {
            onStreamEvent?.({ type: 'reasoning-start' });
          }
          else if (streamPart.type === 'reasoning-end') {
            onStreamEvent?.({ type: 'reasoning-end' });
          }
          // Tool events
          else if (streamPart.type === 'tool-call') {
            onStreamEvent?.({ type: 'tool-call', toolName: streamPart.toolName, args: streamPart.args });
          }
          else if (streamPart.type === 'tool-result') {
            onStreamEvent?.({ type: 'tool-result', toolName: streamPart.toolName, result: streamPart.result });
          }
          // Tool approval request
          else if (streamPart.type === 'tool-approval-request') {
            onToolApprovalRequest?.(streamPart as AppStreamToolApprovalRequest);
          }
          // Subagent events
          else if (streamPart.type?.startsWith('subagent-')) {
            onSubagentEvent?.(streamPart as SharedSubagentStreamEvent);
          }
          // Stream error
          else if (streamPart.type === 'error') {
            onError?.(new Error(extractErrorMessage(streamPart.error)));
            return;
          }
        } catch {
          if (data && data !== '{}') {
            onChunk?.(data);
          }
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTimeout = /timeout|aborted|network.*(closed|reset|disconnected)/i.test(msg);
    const error = new Error(isTimeout ? 'Timeout: a conexão foi encerrada.' : msg || 'Erro na leitura do stream');
    onError?.(error);
  }
}
