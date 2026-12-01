/** Bounds the Stop caller's wait without abandoning the in-flight start owner.
 * The completion still belongs to the hook and must cancel a late server ACK. */
export async function waitForPendingStartCancellation(completion: Promise<boolean>, onTimeout: () => void, timeoutMs = 15_000): Promise<boolean> {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 15_000) throw new Error('INVALID_PENDING_CANCEL_DEADLINE');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      completion,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => {
          onTimeout();
          resolve(false);
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
