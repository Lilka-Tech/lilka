import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class QueryTriggersUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
  ) {}

  async execute(): Promise<TriggerEntity[]> {
    this.logger.info('Fetching all triggers');
    return this.triggerRepository.findAll();
  }
}
