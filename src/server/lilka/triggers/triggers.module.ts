import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { TaskExecutionContract } from './domain/contracts/task-execution.contract';
import { TriggerServiceContract } from './domain/contracts/trigger-service.contract';
import { TriggerEntity } from './domain/entities/trigger.entity';
import { TriggerRepository } from './domain/repositories/trigger.repository';
import { ChangeTriggerStatusUseCase } from './domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from './domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from './domain/use-cases/delete-trigger.use-case';
import { FireWebhookTriggerUseCase } from './domain/use-cases/fire-webhook-trigger.use-case';
import { QueryTriggerByIdUseCase } from './domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from './domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from './domain/use-cases/update-trigger.use-case';
import { WebhookTriggerController } from './inbound/controllers/webhook-trigger.controller';
import { TriggerFormatter } from './inbound/formatters/trigger.formatter';
import { TriggerRouter } from './inbound/routers/trigger.router';
import { EventPublisherAdapter } from './outbound/adapters/event-publisher.adapter';
import { TaskExecutionAdapter } from './outbound/adapters/task-execution.adapter';
import { TriggerAdapter } from './outbound/adapters/trigger.adapter';
import { TriggerCronAdapter } from './outbound/adapters/trigger-cron.adapter';
import { TriggerWatcherAdapter } from './outbound/adapters/trigger-watcher.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([TriggerEntity]), TasksModule],
  controllers: [WebhookTriggerController],
  providers: [
    TriggerRouter,
    TriggerFormatter,
    TriggerRepository,
    QueryTriggersUseCase,
    QueryTriggerByIdUseCase,
    CreateTriggerUseCase,
    UpdateTriggerUseCase,
    DeleteTriggerUseCase,
    ChangeTriggerStatusUseCase,
    FireWebhookTriggerUseCase,
    TriggerWatcherAdapter,
    TriggerCronAdapter,
    TriggerAdapter,
    TaskExecutionAdapter,
    {
      provide: TriggerServiceContract,
      useClass: TriggerAdapter,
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
    ChangeTriggerStatusUseCase,
    FireWebhookTriggerUseCase,
    TriggerServiceContract,
  ],
})
export class TriggersModule {}
