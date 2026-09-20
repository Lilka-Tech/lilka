import { tryPortableNativeLock } from '../domain/services/harness-native-filesystem';

/** Kernel ownership spans the complete read/compare/write transaction. */
export async function withPortableRootLock<T>(root: string, operation: () => Promise<T>, name = '.lilka-sync.lock'): Promise<T> {
  const deadline = Date.now() + 15_000;
  while (true) {
    const lock = tryPortableNativeLock(root, name);
    if (lock) {
      try {
        return await operation();
      } finally {
        lock.release();
      }
    }
    if (Date.now() >= deadline) throw new Error(`Portable synchronization lock timed out: ${root}/${name}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
