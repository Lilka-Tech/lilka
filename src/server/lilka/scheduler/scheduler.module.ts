import { Module } from '@nestjs/common';
import { CronJobRegistryContract } from './domain/contracts/cron-job-registry.contract';
import { CronScheduleContract } from './domain/contracts/cron-schedule.contract';
import { CronJobManagerService } from './domain/services/cron-job-manager.service';
import { InactivityDebounceService } from './domain/services/inactivity-debounce.service';
import { RegisterCronJobUseCase } from './domain/use-cases/register-cron-job.use-case';
import { UnregisterCronJobUseCase } from './domain/use-cases/unregister-cron-job.use-case';
import { UpdateCronJobUseCase } from './domain/use-cases/update-cron-job.use-case';
import { NodeCronScheduleAdapter } from './outbound/adapters/node-cron-schedule.adapter';

@Module({
  providers: [
    NodeCronScheduleAdapter,
    CronJobManagerService,
    InactivityDebounceService,
    RegisterCronJobUseCase,
    UpdateCronJobUseCase,
    UnregisterCronJobUseCase,
    {
      provide: CronScheduleContract,
      useExisting: NodeCronScheduleAdapter,
    },
    {
      provide: CronJobRegistryContract,
      useExisting: CronJobManagerService,
    },
  ],
  exports: [CronJobRegistryContract, InactivityDebounceService],
})
export class SchedulerModule {}
