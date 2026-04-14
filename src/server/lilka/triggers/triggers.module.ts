import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { EventPublisherAdapter } from '@/server/shared/common/events/event-publisher.adapter';
import { EventsModule } from '@/server/shared/common/events/events.module';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { TaskExecutionContract } from './domain/contracts/task-execution.contract';
import { TriggerServiceContract } from './domain/contracts/trigger-service.contract';
import { TriggerEntity } from './domain/entities/trigger.entity';
import { TriggerRepository } from './domain/repositories/trigger.repository';
import { TriggerService } from './domain/services/trigger.service';
import { TriggerFormatter } from './inbound/formatters/trigger.formatter';
import { TriggerRouter } from './inbound/routers/trigger.router';
import { TaskExecutionAdapter } from './outbound/adapters/task-execution.adapter';
import { TriggerCronAdapter } from './outbound/adapters/trigger-cron.adapter';
import { TriggerWatcherAdapter } from './outbound/adapters/trigger-watcher.adapter';
import { TriggersAdapter } from './outbound/adapters/triggers.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([TriggerEntity]), TasksModule, EventsModule],
  providers: [
    TriggerRouter,
    TriggerFormatter,
    TriggerService,
    TriggerRepository,
    TriggerWatcherAdapter,
    TriggerCronAdapter,
    TriggersAdapter,
    TaskExecutionAdapter,
    {
      provide: TriggerServiceContract,
      useClass: TriggersAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
    {
      provide: TaskExecutionContract,
      useClass: TaskExecutionAdapter,
    },
  ],
  exports: [TriggerService, TriggerServiceContract],
})
export class TriggersModule {}
