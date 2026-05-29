import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { FileChangeHandlerContract } from '@/server/lilka/filesystem-watcher/domain/contracts/file-change-handler.contract';
import { FilesystemWatcherModule } from '@/server/lilka/filesystem-watcher/filesystem-watcher.module';
import { CronTickHandlerContract } from '@/server/lilka/scheduler/domain/contracts/cron-tick-handler.contract';
import { SchedulerModule } from '@/server/lilka/scheduler/scheduler.module';
import { TaskExecutionContract } from '@/server/lilka/triggers/domain/contracts/task-execution.contract';
import { TriggerRuntimeNotifierContract } from '@/server/lilka/triggers/domain/contracts/trigger-runtime-notifier.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { DeleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/delete-trigger.use-case';
import { FireCronTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case';
import { FireFileWatchTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-file-watch-trigger.use-case';
import { FireWebhookTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-webhook-trigger.use-case';
import { QueryTriggerByIdUseCase } from '@/server/lilka/triggers/domain/use-cases/query-trigger-by-id.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { UpdateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/update-trigger.use-case';
import { TriggerRouter } from '@/server/lilka/triggers/inbound/routers/trigger.router';
import { TriggerRuntimeRegistrationAdapter } from '@/server/lilka/triggers/outbound/adapters/trigger-runtime-registration.adapter';
import { WebhookRouteAdapter } from '@/server/lilka/triggers/outbound/adapters/webhook-route.adapter';

export const taskExecutionMock = {
  createAgencyTask: async () => [{ id: 'task-1' }, null] as const,
  executeSafely: () => {},
};

export async function createTriggersTestApp() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [TriggerEntity],
        synchronize: true,
        autoLoadEntities: false,
      }),
      TypeOrmModule.forFeature([TriggerEntity]),
      LoggerModule.forRoot({
        pinoHttp: { level: 'silent' },
      }),
      FilesystemWatcherModule,
      SchedulerModule,
    ],
    providers: [
      TriggerRouter,
      TriggerRepository,
      QueryTriggersUseCase,
      QueryTriggerByIdUseCase,
      CreateTriggerUseCase,
      UpdateTriggerUseCase,
      DeleteTriggerUseCase,
      ChangeTriggerStatusUseCase,
      FireWebhookTriggerUseCase,
      FireFileWatchTriggerUseCase,
      FireCronTriggerUseCase,
      TriggerRuntimeRegistrationAdapter,
      WebhookRouteAdapter,
      {
        provide: TriggerRuntimeNotifierContract,
        useExisting: TriggerRuntimeRegistrationAdapter,
      },
      {
        provide: TaskExecutionContract,
        useValue: taskExecutionMock,
      },
      {
        provide: FileChangeHandlerContract,
        useExisting: FireFileWatchTriggerUseCase,
      },
      {
        provide: CronTickHandlerContract,
        useExisting: FireCronTriggerUseCase,
      },
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, moduleRef };
}
