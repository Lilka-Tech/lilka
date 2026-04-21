import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class QueryAgentUsageUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
  ) {}

  async execute(agentId: string, days: number) {
    this.logger.info(`input=${JSON.stringify({ agentId, days })}`);
    const since = new Date(Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000);
    const result = await this.repo.findUsageForAgent(agentId, since);
    this.logger.info('completed');
    return result;
  }
}
