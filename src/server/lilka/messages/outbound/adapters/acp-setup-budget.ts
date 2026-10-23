import { createHash } from 'node:crypto';
export class AcpSetupBudgetError extends Error {
  constructor(readonly code: 'ACP_SETUP_CIRCUIT_OPEN' | 'ACP_SETUP_DEADLINE' | 'ACP_SETUP_CAPACITY' | 'ACP_SETUP_LATE_CLEANUP_FAILED') {
    super(code);
  }
}
/** Setup only. Retains bounded ownership of operations that ignore cancellation. */
export class AcpSetupBudget {
  private readonly circuits = new Map<string, { failures: number; until: number }>();
  private readonly retained = new Map<symbol, () => Promise<void>>();
  private outstanding = 0;
  private cleanupWork?: Promise<void>;
  constructor(
    private readonly options = {
      deadlineMs: 60_000,
      delays: [500, 1500],
      failureThreshold: 3,
      cooldownMs: 30_000,
    },
  ) {}
  key(configuration: unknown): string {
    return createHash('sha256').update(JSON.stringify(configuration)).digest('hex');
  }
  snapshot() {
    return {
      outstanding: this.outstanding,
      cleanupRequired: this.retained.size,
      circuits: this.circuits.size,
    };
  }
  private async invoke<T>(
    operation: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    cleanupLate?: (value: T) => Promise<void>,
  ): Promise<T> {
    if (this.outstanding >= 32) throw new AcpSetupBudgetError('ACP_SETUP_CAPACITY');
    this.outstanding++;
    const ticket = Symbol();
    let released = false;
    let cleaning: Promise<void> | undefined;
    const release = () => {
      if (!released) {
        released = true;
        this.outstanding--;
      }
    };
    const cleanup = (value: T): Promise<void> =>
      (cleaning ??= (async () => {
        if (cleanupLate) {
          try {
            await cleanupLate(value);
          } catch {
            this.retained.set(ticket, async () => {
              await cleanupLate(value);
              this.retained.delete(ticket);
              release();
            });
            throw new AcpSetupBudgetError('ACP_SETUP_LATE_CLEANUP_FAILED');
          }
        }
        release();
      })());
    let result: { value: T } | undefined;
    let abort: () => void = () => {};
    const work = Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return operation(signal);
      })
      .then(
        async (value) => {
          result = { value };
          if (signal.aborted) {
            await cleanup(value);
            throw signal.reason;
          }
          return value;
        },
        (error) => {
          release();
          throw error;
        },
      );
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => {
        if (result)
          void cleanup(result.value).catch(() => {
            /* retained ownership is exposed and retried before future setup */
          });
        reject(signal.reason);
      };
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
    try {
      const value = await Promise.race([work, cancelled]);
      if (signal.aborted) {
        await cleanup(value);
        throw signal.reason;
      }
      release();
      return value;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
  async run<T>(
    key: string,
    operation: (signal: AbortSignal) => Promise<T>,
    recoverable: (error: unknown) => boolean,
    signal?: AbortSignal,
    onRetry?: (attempt: number) => void,
    cleanupLate?: (value: T) => Promise<void>,
  ): Promise<T> {
    signal?.throwIfAborted();
    if (this.cleanupWork) throw new AcpSetupBudgetError('ACP_SETUP_LATE_CLEANUP_FAILED');
    const circuit = this.circuits.get(key);
    if (circuit && circuit.until > Date.now()) throw new AcpSetupBudgetError('ACP_SETUP_CIRCUIT_OPEN');
    const deadline = new AbortController();
    const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
    const timer = setTimeout(() => deadline.abort(new AcpSetupBudgetError('ACP_SETUP_DEADLINE')), this.options.deadlineMs);
    try {
      if (this.retained.size) {
        const work = Promise.resolve().then(async () => {
          for (const cleanup of this.retained.values()) await cleanup();
        });
        this.cleanupWork = work;
        void work
          .finally(() => {
            if (this.cleanupWork === work) this.cleanupWork = undefined;
          })
          .catch(() => {});
        await setupWithinSignal(work, combined);
      }
      for (let attempt = 0; ; attempt++) {
        combined.throwIfAborted();
        try {
          const value = await this.invoke(operation, combined, cleanupLate);
          this.circuits.delete(key);
          return value;
        } catch (error) {
          combined.throwIfAborted();
          if (error instanceof AcpSetupBudgetError || !recoverable(error) || attempt >= this.options.delays.length) throw error;
          onRetry?.(attempt + 1);
          await abortableSetupDelay(this.options.delays[attempt], combined);
        }
      }
    } catch (error) {
      if (!signal?.aborted && (deadline.signal.aborted || recoverable(error))) {
        const failures = (this.circuits.get(key)?.failures ?? 0) + 1;
        this.circuits.delete(key);
        this.circuits.set(key, {
          failures,
          until: failures >= this.options.failureThreshold ? Date.now() + this.options.cooldownMs : 0,
        });
        while (this.circuits.size > 128) this.circuits.delete(this.circuits.keys().next().value!);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
export function abortableSetupDelay(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const done = () => {
      signal.removeEventListener('abort', abort);
      resolve();
    };
    const timer = setTimeout(done, ms);
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      reject(signal.reason);
    };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}
export const acpSetupBudget = new AcpSetupBudget();

function setupWithinSignal<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener('abort', abort);
      reject(signal.reason);
    };
    signal.addEventListener('abort', abort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}
