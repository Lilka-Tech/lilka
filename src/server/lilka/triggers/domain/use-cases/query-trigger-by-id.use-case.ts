import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class QueryTriggerByIdUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
  ) {}

  async execute(id: string): Promise<TriggerEntity | null> {
    this.logger.info({ id }, 'Fetching trigger by id');
    return this.triggerRepository.findById(id);
  }
}
