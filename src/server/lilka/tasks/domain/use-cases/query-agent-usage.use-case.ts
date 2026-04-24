import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { UserProfileEntity } from '@/server/lilka/user-profile/domain/entities/user-profile.entity';
import { TaskRepository } from '../repositories/task.repository';

@Injectable()
export class QueryAgentUsageUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    @InjectRepository(UserProfileEntity)
    private readonly userProfileRepo: Repository<UserProfileEntity>,
  ) {}

  async execute(agentId: string, days: number) {
    this.logger.info(`input=${JSON.stringify({ agentId, days })}`);
    const since = new Date(Date.now() - Math.max(1, days) * 24 * 60 * 60 * 1000);
    const profile = await this.userProfileRepo.findOne({ where: {} });
    const result = await this.repo.findUsageForAgent(agentId, since, profile?.id);
    this.logger.info('completed');
    return result;
  }
}
