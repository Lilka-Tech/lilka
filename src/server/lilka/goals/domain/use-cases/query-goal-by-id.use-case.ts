import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GoalRepository } from '../repositories/goal.repository';

@Injectable()
export class QueryGoalByIdUseCase {
  constructor(
    private readonly goalRepository: GoalRepository,
    @InjectPinoLogger(QueryGoalByIdUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string) {
    this.logger.info(`input=${id}`);
    const result = await this.goalRepository.findById(id);
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }
}
