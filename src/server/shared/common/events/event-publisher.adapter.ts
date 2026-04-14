import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EventPublisherSharedContract } from './event-publisher-shared.contract';

@Injectable()
export class EventPublisherAdapter extends EventPublisherSharedContract {
  constructor(private readonly eventEmitter: EventEmitter2) {
    super();
  }

  publish<TPayload>(name: string, payload: TPayload): void {
    this.eventEmitter.emit(name, payload);
  }
}
