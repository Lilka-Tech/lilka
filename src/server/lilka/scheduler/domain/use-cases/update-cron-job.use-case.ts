import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CronJobRegistryContract, type CronJobConfig } from '../contracts/cron-job-registry.contract';

@Injectable()
export class UpdateCronJobUseCase {
  constructor(
    @InjectPinoLogger(UpdateCronJobUseCase.name)
    private readonly logger: PinoLogger,
    private readonly cronJobRegistry: CronJobRegistryContract,
  ) {}

  execute(config: CronJobConfig): void {
    this.logger.info({ subscriberId: config.subscriberId, expression: config.cronExpression }, 'Updating cron job');
    this.cronJobRegistry.update(config);
    this.logger.info({ subscriberId: config.subscriberId }, 'Cron job updated');
  }
}
