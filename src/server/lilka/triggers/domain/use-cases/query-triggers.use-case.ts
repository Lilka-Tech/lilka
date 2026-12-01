import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TriggerEntity } from '../entities/trigger.entity';
import { TriggerRepository } from '../repositories/trigger.repository';

@Injectable()
export class QueryTriggersUseCase {
  constructor(
    @InjectPinoLogger(QueryTriggersUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
  ) {}

  executionObservation(triggerId: string, projectId: string) {
    return this.triggerRepository.executionObservation(triggerId, projectId);
  }

  async execute(projectId: string): Promise<TriggerEntity[]> {
    this.logger.debug(`input=${JSON.stringify({ projectId })}`);
    try {
      const triggers = await this.triggerRepository.findAllByProject(projectId);
      this.logger.debug(`completed`);
      return triggers;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
