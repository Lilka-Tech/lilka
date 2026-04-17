import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../../domain/contracts/event-publisher.contract';

@Injectable()
export class EventPublisherAdapter extends EventPublisherContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly eventEmitter: EventEmitter2,
  ) {
    super();
  }

  publish<TPayload>(name: string, payload: TPayload): void {
    this.logger.debug({ event: name }, 'Publishing event');
    this.eventEmitter.emit(name, payload);
    this.logger.debug({ event: name }, 'Event published');
  }
}
