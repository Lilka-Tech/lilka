import { Global, Module } from '@nestjs/common';
import { EventPublisherAdapter } from './event-publisher.adapter';

@Global()
@Module({
  providers: [EventPublisherAdapter],
  exports: [EventPublisherAdapter],
})
export class EventsModule {}
