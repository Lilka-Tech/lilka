export type StreamCallback = (chunk: string) => void;
export type ErrorCallback = (error: Error) => void;

export interface SubagentStreamEvent {
  type: 'subagent-start' | 'subagent-text-delta' | 'subagent-tool-call' | 'subagent-done' | 'subagent-error';
  subagentId: string;
  depth: number;
  role?: string;
  text?: string;
  toolName?: string;
  args?: unknown;
  result?: string;
  error?: string;
}

export type SubagentEventCallback = (event: SubagentStreamEvent) => void;

interface ExecuteStreamOptions {
  trpcUrl: string;
  procedure: string;
  input: Record<string, unknown>;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
  onSubagentEvent?: SubagentEventCallback;
}

function parseSSEData(line: string): string | null {
  if (line.startsWith('data: ')) {
    return line.slice(6);
  }
  return null;
}

export async function executeStream({
  trpcUrl,
  procedure,
  input,
  onChunk,
  onError,
  onSubagentEvent,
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
          // Next data line will contain the error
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

          // tRPC subscription data envelope
          if (parsed.result?.type === 'data' && parsed.result?.data) {
            const streamPart = parsed.result.data;
            if (streamPart.type === 'text-delta' && streamPart.textDelta) {
              onChunk?.(streamPart.textDelta);
            } else if (streamPart.type?.startsWith('subagent-')) {
              onSubagentEvent?.(streamPart as SubagentStreamEvent);
            } else if (streamPart.type === 'error') {
              onError?.(new Error(streamPart.error || 'Erro na geração'));
              return;
            }
          }
        } catch {
          // Not JSON, might be raw text
          if (data && data !== '{}') {
            onChunk?.(data);
          }
        }
      }
    }
  } catch (err) {
    const error = err instanceof Error ? err : new Error('Erro na leitura do stream');
    onError?.(error);
  }
}
