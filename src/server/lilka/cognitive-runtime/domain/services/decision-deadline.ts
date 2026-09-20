export const DEFAULT_DECISION_TIMEOUT_MS = 2_000;

/** Bound decision I/O even when the backend or a capability refresh ignores cancellation. */
export async function withDecisionDeadline<T>(
  operation: (signal: AbortSignal) => T | PromiseLike<T>,
  timeoutMs = DEFAULT_DECISION_TIMEOUT_MS,
  abortSignal?: AbortSignal,
): Promise<T> {
  abortSignal?.throwIfAborted();
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => {
      controller.abort(abortSignal?.reason);
      reject(abortSignal?.reason ?? new Error('decision_aborted'));
    };
    abortSignal?.addEventListener('abort', abort, { once: true });
    timeout = setTimeout(() => {
      controller.abort();
      reject(new Error('decision_timeout'));
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation(controller.signal), cancelled]);
  } finally {
    clearTimeout(timeout);
    if (abort) abortSignal?.removeEventListener('abort', abort);
  }
}
