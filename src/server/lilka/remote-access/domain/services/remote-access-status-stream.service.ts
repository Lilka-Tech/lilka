import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { RemoteAccessStatusEntity } from '../entities/remote-access-status.entity';

@Injectable()
export class RemoteAccessStatusStreamService {
  private readonly emitter = new EventEmitter();

  constructor(private readonly logger: PinoLogger) {}

  publish(status: RemoteAccessStatusEntity): void {
    this.logger.debug(`remote access status changed tunnel=${status.tunnel.running} telegram=${status.telegram.running}`);
    this.emitter.emit('remote-access.status', status);
  }

  async *subscribe(initialStatus: RemoteAccessStatusEntity): AsyncIterable<RemoteAccessStatusEntity> {
    this.logger.debug('subscribing to remote access status stream');
    yield initialStatus;

    const iterator = on(this.emitter, 'remote-access.status') as AsyncIterableIterator<[RemoteAccessStatusEntity]>;

    try {
      for await (const [status] of iterator) {
        yield status;
      }
    } finally {
      await iterator.return?.(undefined);
    }
  }
}
