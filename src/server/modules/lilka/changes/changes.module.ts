import { Global, Module } from '@nestjs/common';
import { EntityChangeTrackerService } from './domain/services/entity-change-tracker.service';
import { ChangesRouter } from './inbound/routers/changes.router';

@Global()
@Module({
  providers: [EntityChangeTrackerService, ChangesRouter],
  exports: [EntityChangeTrackerService],
})
export class ChangesModule {}
