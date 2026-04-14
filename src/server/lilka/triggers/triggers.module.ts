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
import { ActivateTriggerUseCase } from './domain/use-cases/activate-trigger.use-case';
import { CreateTriggerUseCase } from './domain/use-cases/create-trigger.use-case';
import { DeactivateTriggerUseCase } from './domain/use-cases/deactivate-trigger.use-case';
import { DeleteTriggerUseCase } from './domain/use-cases/delete-trigger.use-case';
import { QueryTriggerByIdUseCase } from './domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from './domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from './domain/use-cases/update-trigger.use-case';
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
    TriggerRepository,
    QueryTriggersUseCase,
    QueryTriggerByIdUseCase,
    CreateTriggerUseCase,
    UpdateTriggerUseCase,
    DeleteTriggerUseCase,
    ActivateTriggerUseCase,
    DeactivateTriggerUseCase,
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
  exports: [
    QueryTriggersUseCase,
    QueryTriggerByIdUseCase,
    CreateTriggerUseCase,
    UpdateTriggerUseCase,
    DeleteTriggerUseCase,
    ActivateTriggerUseCase,
    DeactivateTriggerUseCase,
    TriggerServiceContract,
  ],
})
export class TriggersModule {}
