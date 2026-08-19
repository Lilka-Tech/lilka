/**
 * Async generators defer their body (and therefore most provider I/O) until
 * `next()`. Priming keeps that failure inside the fallback decision boundary
 * while replaying the first item exactly once to the normal collector.
 */
export type StreamOutputSignificance = 'observational' | 'meaningful';

export function classifyMessageStreamOutput(value: unknown): StreamOutputSignificance {
  if (!value || typeof value !== 'object') return 'meaningful';
  const type = (value as { type?: unknown }).type;
  return type === 'start' || type === 'start-step' || type === 'stream-event' || type === 'provider-metadata' ? 'observational' : 'meaningful';
}

export async function primeAsyncGenerator<T, R>(
  source: AsyncGenerator<T, R, unknown>,
  classify: (value: T) => StreamOutputSignificance = classifyMessageStreamOutput,
): Promise<AsyncGenerator<T, R, unknown>> {
  const buffered: T[] = [];
  let terminal: IteratorResult<T, R> | undefined;
  try {
    while (true) {
      terminal = await source.next();
      if (terminal.done) break;
      buffered.push(terminal.value);
      if (classify(terminal.value) === 'meaningful') break;
    }
  } catch (error) {
    try {
      await source.return?.(undefined as R);
    } catch {
      // Preserve the provider error that selected fallback; cleanup is best effort.
    }
    throw error;
  }
  return (async function* replay(): AsyncGenerator<T, R, unknown> {
    try {
      yield* buffered;
      if (terminal?.done) return terminal.value;
      return yield* source;
    } finally {
      if (source.return) await source.return(undefined as R);
    }
  })();
}
