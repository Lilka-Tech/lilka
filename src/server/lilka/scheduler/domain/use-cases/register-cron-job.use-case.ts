import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type CronJobConfig, CronJobRegistryContract } from '../contracts/cron-job-registry.contract';

@Injectable()
export class RegisterCronJobUseCase {
  constructor(
    @InjectPinoLogger(RegisterCronJobUseCase.name)
    private readonly logger: PinoLogger,
    private readonly cronJobRegistry: CronJobRegistryContract,
  ) {}

  execute(config: CronJobConfig): void {
    this.logger.info({ subscriberId: config.subscriberId, expression: config.cronExpression }, 'Registering cron job');
    this.cronJobRegistry.register(config);
    this.logger.info({ subscriberId: config.subscriberId }, 'Cron job registered');
  }
}
