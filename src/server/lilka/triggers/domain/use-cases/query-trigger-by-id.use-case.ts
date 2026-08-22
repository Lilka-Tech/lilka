import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class QueryTriggerByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryTriggerByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
  ) {}

  async execute(projectId: string, id: string): Promise<TriggerEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ projectId, id })}`);
    try {
      const trigger = await this.triggerRepository.findByProjectAndId(projectId, id);
      this.logger.debug(`completed`);
      return trigger;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
