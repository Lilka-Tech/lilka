import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GoalRepository } from '../repositories/goal.repository';
import { GoalRunnerService } from '../services/goal-runner.service';
import { type CreateGoalInput, MAX_GOAL_ITERATIONS, MIN_GOAL_ITERATIONS } from '../types/goal.types';

@Injectable()
export class CreateGoalUseCase {
  constructor(
    private readonly goalRepository: GoalRepository,
    private readonly goalRunner: GoalRunnerService,
    @InjectPinoLogger(CreateGoalUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: CreateGoalInput) {
    this.logger.info(`input=${JSON.stringify({ title: input.title, executorType: input.executorType, maxIterations: input.maxIterations })}`);
    this.assertValid(input);
    const goal = await this.goalRepository.create({
      title: input.title.trim(),
      objective: input.objective.trim(),
      successCriteria: input.successCriteria?.trim() || null,
      stopConditions: input.stopConditions?.trim() || null,
      maxIterations: input.maxIterations,
      executorType: input.executorType,
      agentId: input.executorType === 'agent' ? (input.agentId ?? null) : null,
      agencyId: input.executorType === 'agency' ? (input.agencyId ?? null) : null,
      context: input.context ?? null,
      status: input.autoStart === false ? 'paused' : 'active',
    });
    if (input.autoStart !== false) {
      const started = await this.goalRunner.start(goal.id);
      return started ?? goal;
    }
    this.logger.info(`completed id=${goal.id}`);
    return goal;
  }

  private assertValid(input: CreateGoalInput): void {
    if (!input.title.trim()) throw new Error('Goal title is required');
    if (!input.objective.trim()) throw new Error('Goal objective is required');
    if (!Number.isInteger(input.maxIterations) || input.maxIterations < MIN_GOAL_ITERATIONS || input.maxIterations > MAX_GOAL_ITERATIONS) {
      throw new Error(`Goal maxIterations must be between ${MIN_GOAL_ITERATIONS} and ${MAX_GOAL_ITERATIONS}`);
    }
    if (input.executorType === 'agent' && !input.agentId) throw new Error('Goal agentId is required when executorType is agent');
    if (input.executorType === 'agency' && !input.agencyId) throw new Error('Goal agencyId is required when executorType is agency');
  }
}
