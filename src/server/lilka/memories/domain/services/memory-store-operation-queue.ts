import { AsyncLocalStorage } from 'node:async_hooks';

/** Reentrant only while the owning callback is alive. A detached descendant
 * cannot retain exclusive access after its parent releases the store. */
export class MemoryStoreOperationQueue {
  private readonly tails = new Map<string, Promise<void>>();
  private readonly context = new AsyncLocalStorage<{ key: string; active: boolean }>();

  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const owner = this.context.getStore();
    if (owner?.active) {
      if (owner.key !== key) throw new Error('Nested memory operations cannot change stores');
      return work();
    }
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tails.set(key, tail);
    await previous;
    const lease = { key, active: true };
    try {
      return await this.context.run(lease, work);
    } finally {
      lease.active = false;
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
