import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EventPublisherContract } from '../../domain/contracts/event-publisher.contract';

@Injectable()
export class EventPublisherAdapter extends EventPublisherContract {
  constructor(private readonly eventEmitter: EventEmitter2) {
    super();
  }

  publish<TPayload>(name: string, payload: TPayload): void {
    this.eventEmitter.emit(name, payload);
  }
}
