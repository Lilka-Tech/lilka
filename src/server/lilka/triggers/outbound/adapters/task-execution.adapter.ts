import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskServiceContract } from '@/server/lilka/tasks/domain/contracts/task-service.contract';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { TaskExecutionContract } from '../../domain/contracts/task-execution.contract';

@Injectable()
export class TaskExecutionAdapter implements TaskExecutionContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly taskService: TaskServiceContract,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
  ) {}

  async createAgencyTask(agencyId: string, input: string): Promise<Result<{ id: string }>> {
    this.logger.info({ agencyId, input }, 'Creating agency task');
    const [task, taskErr] = await this.taskService.create({
      type: 'agency',
      agencyId,
      input,
    });
    if (taskErr) {
      this.logger.error({ agencyId, input, error: taskErr.message }, 'Failed to create agency task');
      return ResultHelper.fail(taskErr);
    }
    if (!task) {
      this.logger.error({ agencyId, input }, 'Failed to create agency task');
      return ResultHelper.fail(new Error('Failed to create task'));
    }
    this.logger.info({ taskId: task.id }, 'Agency task created');
    return ResultHelper.ok({ id: task.id });
  }

  executeSafely(taskId: string): void {
    this.logger.info({ taskId }, 'Executing task safely');
    this.executeTaskUseCase.execute(taskId).catch((err) => {
      const stack = err instanceof Error ? err.stack || err.message : String(err);
      this.logger.error(`Execution error for task ${taskId}: ${stack}`, err);
    });
  }
}
