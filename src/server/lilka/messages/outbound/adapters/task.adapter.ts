import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QueryTaskByIdUseCase } from '@/server/lilka/tasks/domain/use-cases/query-task-by-id.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { TaskContract } from '../../domain/contracts/task.contract';
import type { TaskSnapshot } from '../../domain/types/task-snapshot.type';
import { TaskSnapshotMapper } from '../mappers/task-snapshot.mapper';

@Injectable()
export class TaskAdapter implements TaskContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryTaskByIdUseCase: QueryTaskByIdUseCase,
    private readonly taskSnapshotMapper: TaskSnapshotMapper,
  ) {}

  async findById(id: string): Promise<Result<TaskSnapshot>> {
    this.logger.info(`id=${id}`);
    try {
      const task = await this.queryTaskByIdUseCase.execute(id);
      if (!task) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(new Error(`Task ${id} not found`));
      }
      this.logger.info(`completed`);
      return ResultHelper.ok(this.taskSnapshotMapper.toSnapshot(task));
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
