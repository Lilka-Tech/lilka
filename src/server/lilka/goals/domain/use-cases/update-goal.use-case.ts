import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GoalRepository } from '../repositories/goal.repository';
import { MAX_GOAL_ITERATIONS, MIN_GOAL_ITERATIONS } from '../types/goal.types';

type UpdateGoalInput = {
  id: string;
  title?: string;
  objective?: string;
  successCriteria?: string | null;
  stopConditions?: string | null;
  maxIterations?: number;
  context?: { currentPath?: string } | null;
};

@Injectable()
export class UpdateGoalUseCase {
  constructor(
    private readonly goalRepository: GoalRepository,
    @InjectPinoLogger(UpdateGoalUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: UpdateGoalInput) {
    this.logger.info(`input=${JSON.stringify({ id: input.id })}`);
    const existing = await this.goalRepository.findById(input.id);
    if (!existing) return null;
    if (input.maxIterations !== undefined) {
      if (!Number.isInteger(input.maxIterations) || input.maxIterations < MIN_GOAL_ITERATIONS || input.maxIterations > MAX_GOAL_ITERATIONS) {
        throw new Error(`Goal maxIterations must be between ${MIN_GOAL_ITERATIONS} and ${MAX_GOAL_ITERATIONS}`);
      }
      if (input.maxIterations < existing.iterationCount) {
        throw new Error(`Goal maxIterations cannot be lower than current iteration count (${existing.iterationCount})`);
      }
    }
    const result = await this.goalRepository.update({
      id: input.id,
      title: input.title?.trim(),
      objective: input.objective?.trim(),
      successCriteria: input.successCriteria === undefined ? undefined : input.successCriteria?.trim() || null,
      stopConditions: input.stopConditions === undefined ? undefined : input.stopConditions?.trim() || null,
      maxIterations: input.maxIterations,
      context: input.context,
    });
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }
}
