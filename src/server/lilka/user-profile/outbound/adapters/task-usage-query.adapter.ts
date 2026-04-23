import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { TaskUsageQueryContract } from '../../domain/contracts/task-usage-query.contract';
import type { TaskUsageRow } from '../../domain/dtos/user-profile.dto';

@Injectable()
export class TaskUsageQueryAdapter implements TaskUsageQueryContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly taskRepository: TaskRepository,
  ) {}

  async findUsageInPeriod(userProfileId: string, periodStart: Date, periodEnd: Date): Promise<TaskUsageRow[]> {
    this.logger.info(`input=${JSON.stringify({ userProfileId, periodStart, periodEnd })}`);
    const rows = await this.taskRepository.findUsageInPeriodForProfile(userProfileId, periodStart, periodEnd);
    this.logger.info(`completed rows=${rows.length}`);
    return rows.map((r) => ({
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      costUsd: r.costUsd,
      status: r.status,
    }));
  }
}
