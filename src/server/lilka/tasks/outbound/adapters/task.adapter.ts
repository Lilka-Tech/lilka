import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { TaskServiceContract } from '../../domain/contracts/task-service.contract';
import { TaskEntity } from '../../domain/entities/task.entity';
import { CreateTaskUseCase } from '../../domain/use-cases/create-task.use-case';

@Injectable()
export class TaskAdapter extends TaskServiceContract {
  constructor(
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async create(data: Partial<TaskEntity>): Promise<Result<TaskEntity>> {
    this.logger.info(`input=${JSON.stringify(data).slice(0, 100)}`);
    try {
      const created = await this.createTaskUseCase.execute(data as Parameters<typeof this.createTaskUseCase.execute>[0]);
      if (!created) {
        this.logger.info(`completed (failed)`);
        return ResultHelper.fail(new Error('Failed to create task'));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(created);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async execute(_id: string): Promise<void> {
    this.logger.info(`id=${_id}`);
    this.logger.info(`completed (no-op)`);
  }
}
