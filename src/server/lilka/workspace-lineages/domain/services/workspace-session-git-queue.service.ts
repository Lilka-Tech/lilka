import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

@Injectable()
export class WorkspaceSessionGitQueueService {
  private readonly queues = new Map<string, Promise<void>>();

  constructor(@InjectPinoLogger(WorkspaceSessionGitQueueService.name) private readonly logger: PinoLogger) {}

  async runExclusive<T>(sessionKey: string, operation: () => Promise<T>): Promise<T> {
    this.logger.info(`input=sessionKey="${sessionKey}"`);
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
      this.logger.info(`completed sessionKey="${sessionKey}"`);
    }
  }
}
