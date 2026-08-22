import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

@Injectable()
export class WorkspaceSessionGitQueueService {
  private readonly queues = new Map<string, Promise<void>>();

  constructor(@InjectPinoLogger(WorkspaceSessionGitQueueService.name) private readonly logger: PinoLogger) {}

  async runExclusive<T>(sessionKey: string, operation: () => Promise<T>): Promise<T> {
    this.logger.debug(`input=sessionKey="${sessionKey}"`);
    const previous = this.queues.get(sessionKey) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => current);
    this.queues.set(sessionKey, tail);
    await previous.catch(() => undefined);
    try {
      return await operation();
    } finally {
      release();
      if (this.queues.get(sessionKey) === tail) this.queues.delete(sessionKey);
      this.logger.debug(`completed sessionKey="${sessionKey}"`);
    }
  }

  /**
   * Acquires several Git boundaries in canonical order. Keeping the ordering in
   * this shared primitive prevents two composite-workspace preparations from
   * deadlocking when they contain the same repositories in a different order.
   */
  async runExclusiveMany<T>(sessionKeys: string[], operation: () => Promise<T>): Promise<T> {
    const keys = [...new Set(sessionKeys)].sort((left, right) => left.localeCompare(right));
    const acquire = async (index: number): Promise<T> => {
      const key = keys[index];
      if (key === undefined) return operation();
      return this.runExclusive(key, () => acquire(index + 1));
    };
    return acquire(0);
  }
}
