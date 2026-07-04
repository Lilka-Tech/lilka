import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { GoalStatus } from '../entities/goal.entity';
import { GoalRepository } from '../repositories/goal.repository';

@Injectable()
export class QueryGoalsUseCase {
  constructor(
    private readonly goalRepository: GoalRepository,
    @InjectPinoLogger(QueryGoalsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(filter?: { status?: GoalStatus }) {
    this.logger.info(`input=${JSON.stringify(filter ?? {})}`);
    const result = await this.goalRepository.findAll(filter);
    this.logger.info(`completed count=${result.length}`);
    return result;
  }
}
