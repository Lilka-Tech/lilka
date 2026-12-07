import { EventEmitter, on } from 'node:events';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

export type CloudTaskLiveEvent =
  | {
      type: 'snapshot';
      agencyId: string;
      tasks: Array<Record<string, unknown>>;
      comments: Array<Record<string, unknown>>;
    }
  | {
      type: 'task.created' | 'task.status' | 'task.comment' | 'task.completed' | 'task.failed';
      agencyId: string;
      task: Record<string, unknown>;
      comment?: Record<string, unknown>;
    };

@Injectable()
export class CloudTaskLiveEventService implements OnModuleDestroy {
  private readonly emitter = new EventEmitter();

  constructor(
    @InjectPinoLogger(CloudTaskLiveEventService.name)
    private readonly logger: PinoLogger,
  ) {
    this.emitter.setMaxListeners(200);
  }

  onModuleDestroy(): void {
    this.emitter.removeAllListeners();
  }

  publish(agencyId: string, event: Exclude<CloudTaskLiveEvent, { type: 'snapshot' }>): void {
    this.logger.debug(`agencyId="${agencyId}" type="${event.type}"`);
    this.emitter.emit(this.channel(agencyId), event);
  }

  async *subscribeAgency(agencyId: string, signal?: AbortSignal): AsyncIterable<CloudTaskLiveEvent> {
    const iterator = on(this.emitter, this.channel(agencyId)) as AsyncIterableIterator<[CloudTaskLiveEvent]>;
    const abort = () => {
      void iterator.return?.();
    };
    signal?.addEventListener('abort', abort);
    try {
      for await (const [event] of iterator) {
        yield event;
      }
    } finally {
      signal?.removeEventListener('abort', abort);
      await iterator.return?.(undefined);
    }
  }

  private channel(agencyId: string): string {
    return `cloud-task-agency:${agencyId}`;
  }
}
