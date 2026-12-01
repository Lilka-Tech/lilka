import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PersistentWatchConfig, PersistentWatchRegistryContract } from '../contracts/persistent-watch-registry.contract';

@Injectable()
export class UpdatePersistentWatchUseCase {
  constructor(
    @InjectPinoLogger(UpdatePersistentWatchUseCase.name)
    private readonly logger: PinoLogger,
    private readonly registry: PersistentWatchRegistryContract,
  ) {}

  execute(config: PersistentWatchConfig): void {
    this.logger.info({ subscriberId: config.subscriberId }, 'Updating persistent watch');
    this.registry.update(config);
    this.logger.info({ subscriberId: config.subscriberId }, 'Persistent watch update completed');
  }
}
