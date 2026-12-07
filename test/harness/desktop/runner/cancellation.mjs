/** Keep termination cooperative until all caller-owned cleanup has settled. */
export class HarnessInterruptedError extends Error {
  constructor(signal) {
    super(`Harness interrupted by ${signal}`);
    this.name = 'HarnessInterruptedError';
    this.code = 'HARNESS_INTERRUPTED';
    this.signal = signal;
  }
}

export async function runWithHarnessSignals(operation, { target = process } = {}) {
  if (typeof operation !== 'function' || !target?.on || !target?.removeListener) throw new TypeError('Harness operation and signal target required');
  const controller = new AbortController();
  const handlers = Object.fromEntries(['SIGINT', 'SIGTERM'].map((signal) => [signal, () => controller.abort(new HarnessInterruptedError(signal))]));
  for (const [signal, handler] of Object.entries(handlers)) target.on(signal, handler);
  try {
    const result = await operation({ signal: controller.signal });
    // An interrupted operation that forgot to check its signal must not return success.
    controller.signal.throwIfAborted();
    return result;
  } finally {
    for (const [signal, handler] of Object.entries(handlers)) target.removeListener(signal, handler);
  }
}
