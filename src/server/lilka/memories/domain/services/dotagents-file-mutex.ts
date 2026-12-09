import { Injectable } from '@nestjs/common';

/**
 * In-process per-path mutex. DotAgents memory files are appended by parallel
 * subagents inside one Lilka process, so a process-local queue is enough to
 * serialize read-modify-write cycles without touching the database.
 */
@Injectable()
export class DotAgentsFileMutex {
  private readonly tails = new Map<string, Promise<void>>();

  async runExclusive<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const current = previous.then(operation, operation);
    const tail = current.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(key, tail);
    try {
      return await current;
    } finally {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
