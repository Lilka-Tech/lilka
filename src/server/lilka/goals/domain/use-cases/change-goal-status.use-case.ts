import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { GoalStatus } from '../entities/goal.entity';
import { GoalRepository } from '../repositories/goal.repository';
import { GoalRunnerService } from '../services/goal-runner.service';

@Injectable()
export class ChangeGoalStatusUseCase {
  constructor(
    private readonly goalRepository: GoalRepository,
    private readonly goalRunner: GoalRunnerService,
    @InjectPinoLogger(ChangeGoalStatusUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string, status: Extract<GoalStatus, 'active' | 'paused' | 'cancelled' | 'completed'>) {
    this.logger.info(`input=${JSON.stringify({ id, status })}`);
    const goal = await this.goalRepository.findById(id);
    if (!goal) return null;
    if (status === 'active') {
      await this.goalRepository.update({ id, status: 'active' });
      return this.goalRunner.start(id);
    }
    const result = await this.goalRepository.update({
      id,
      status,
      ...(status === 'cancelled' || status === 'completed' ? { currentTaskId: null } : {}),
      lastDecisionReason: `Goal status changed manually to ${status}.`,
    });
    this.logger.info(`completed found=${Boolean(result)}`);
    return result;
  }
}
