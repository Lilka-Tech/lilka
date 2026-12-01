import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PersistentWatchConfig, PersistentWatchRegistryContract } from '../contracts/persistent-watch-registry.contract';

@Injectable()
export class RegisterPersistentWatchUseCase {
  constructor(
    @InjectPinoLogger(RegisterPersistentWatchUseCase.name)
    private readonly logger: PinoLogger,
    private readonly registry: PersistentWatchRegistryContract,
  ) {}

  execute(config: PersistentWatchConfig): void {
    this.logger.info({ subscriberId: config.subscriberId }, 'Registering persistent watch');
    this.registry.register(config);
    this.logger.info({ subscriberId: config.subscriberId }, 'Persistent watch registration completed');
  }
}
