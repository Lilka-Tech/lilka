import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CronJobRegistryContract } from '../contracts/cron-job-registry.contract';

@Injectable()
export class UnregisterCronJobUseCase {
  constructor(
    @InjectPinoLogger(UnregisterCronJobUseCase.name)
    private readonly logger: PinoLogger,
    private readonly cronJobRegistry: CronJobRegistryContract,
  ) {}

  execute(subscriberId: string): void {
    this.logger.info({ subscriberId }, 'Unregistering cron job');
    this.cronJobRegistry.unregister(subscriberId);
    this.logger.info({ subscriberId }, 'Cron job unregistered');
  }
}
