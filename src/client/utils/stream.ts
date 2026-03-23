export type StreamCallback = (chunk: string) => void;
export type CompletionCallback = () => void;
export type ErrorCallback = (error: Error) => void;

interface ExecuteStreamOptions {
  trpcUrl: string;
  procedure: string;
  input: Record<string, unknown>;
  onChunk?: StreamCallback;
  onComplete?: CompletionCallback;
  onError?: ErrorCallback;
}

export async function executeStream({
  trpcUrl,
  procedure,
  input,
  onChunk,
  onComplete,
  onError,
}: ExecuteStreamOptions): Promise<void> {
  let response: Response;

  try {
    response = await fetch(`${trpcUrl}/${procedure}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ json: input }),
    });
  } catch (err) {
    const error = err instanceof Error ? err : new Error('Network error');
    onError?.(error);
    return;
  }

  if (!response.ok) {
    onError?.(new Error(`Request failed with status ${response.status}`));
    return;
  }

  const reader = response.body?.getReader();
  const decoder = new TextDecoder();

  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value);
        onChunk?.(chunk);
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error('Stream read error');
      onError?.(error);
      return;
    }
  }

  onComplete?.();
}
