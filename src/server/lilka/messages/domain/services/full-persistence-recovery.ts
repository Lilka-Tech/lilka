/** Bounded recovery of terminal storage only. Never wrap inference or tool effects. */
import { isSqliteFull } from '@/server/shared/helpers/sqlite-storage-error.helper';

export { isSqliteFull };

const policies = new WeakMap<object, FullPersistenceRecovery>();
/** Identity-shared across use-case failure cleanup and the owning run's finally. */
export function fullPersistenceRecovery(error: unknown): FullPersistenceRecovery | undefined {
  if (!isSqliteFull(error) || !error || typeof error !== 'object') return undefined;
  let recovery = policies.get(error);
  if (!recovery) {
    recovery = new FullPersistenceRecovery();
    policies.set(error, recovery);
  }
  return recovery;
}
export class FullPersistenceRecovery {
  private readonly deadline: number;
  private attempts = 0;
  private lastFailure: unknown;
  constructor(private readonly limits = { maxAttempts: 16, maxElapsedMs: 5000 }) {
    if (
      !Number.isSafeInteger(limits.maxAttempts) ||
      limits.maxAttempts < 1 ||
      limits.maxAttempts > 16 ||
      !Number.isFinite(limits.maxElapsedMs) ||
      limits.maxElapsedMs < 1 ||
      limits.maxElapsedMs > 5000
    )
      throw Error('INVALID_FULL_PERSISTENCE_POLICY');
    this.deadline = performance.now() + limits.maxElapsedMs;
  }
  async run<T>(operation: () => Promise<T>): Promise<T> {
    let failures = 0;
    for (;;) {
      if (this.attempts >= this.limits.maxAttempts || performance.now() >= this.deadline)
        throw this.lastFailure ?? Error('FULL_PERSISTENCE_RECOVERY_EXHAUSTED');
      this.attempts++;
      try {
        return await operation();
      } catch (error) {
        if (!isSqliteFull(error)) throw error;
        this.lastFailure = error;
        const delay = Math.min(400, 50 * 2 ** Math.min(failures++, 3));
        if (this.attempts >= this.limits.maxAttempts || performance.now() + delay >= this.deadline) throw error;
        // Cancellation cannot abandon an actual terminal write or authorize inference.
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
    }
  }
}
