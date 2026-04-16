import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { QueryTaskByIdUseCase } from '@/server/lilka/tasks/domain/use-cases/query-task-by-id.use-case';
import type { Result } from '@/server/shared/types/result-helper.type';
import { TaskContract } from '../../domain/contracts/task.contract';

@Injectable()
export class TaskAdapter extends TaskContract {
  constructor(
    private readonly logger: PinoLogger,
    @Inject(QueryTaskByIdUseCase) private readonly queryTaskByIdUseCase: QueryTaskByIdUseCase,
  ) {
    super();
  }

  async findById(id: string): Promise<Result<TaskEntity>> {
    this.logger.info(`id=${id}`);
    try {
      const task = await this.queryTaskByIdUseCase.execute(id);
      if (!task) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(new Error(`Task ${id} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(task);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
