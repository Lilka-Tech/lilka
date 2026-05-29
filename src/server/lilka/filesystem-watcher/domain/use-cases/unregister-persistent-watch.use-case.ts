import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PersistentWatchRegistryContract } from '../contracts/persistent-watch-registry.contract';

@Injectable()
export class UnregisterPersistentWatchUseCase {
  constructor(
    @InjectPinoLogger(UnregisterPersistentWatchUseCase.name)
    private readonly logger: PinoLogger,
    private readonly registry: PersistentWatchRegistryContract,
  ) {}

  execute(subscriberId: string): void {
    this.logger.info({ subscriberId }, 'Unregistering persistent watch');
    this.registry.unregister(subscriberId);
    this.logger.info({ subscriberId }, 'Persistent watch unregistration completed');
  }
}
