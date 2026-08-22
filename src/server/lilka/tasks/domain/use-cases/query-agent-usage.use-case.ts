import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { UserProfileQueryContract } from '../contracts/user-profile-query.contract';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class QueryAgentUsageUseCase {
  constructor(
    @InjectPinoLogger(QueryAgentUsageUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly userProfileQuery: UserProfileQueryContract,
  ) {}

  async execute(agentId: string, days: number) {
    this.logger.debug(`input=${JSON.stringify({ agentId, days })}`);
    const since = new Date(Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000);
    const userProfileId = await this.userProfileQuery.findCurrentProfileId();
    const result = await this.repo.findUsageForAgent(agentId, since, userProfileId ?? undefined);
    this.logger.debug('completed');
    return result;
  }
}
