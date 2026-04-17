import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TaskExecutionContract } from '../../domain/contracts/task-execution.contract';

@Injectable()
export class TaskExecutionAdapter extends TaskExecutionContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
  ) {
    super();
  }

  executeSafely(taskId: string): void {
    this.logger.info({ taskId }, 'Executing task safely');
    this.executeTaskUseCase.execute(taskId).catch((err) => {
      const stack = err instanceof Error ? err.stack || err.message : String(err);
      this.logger.error(`Execution error for task ${taskId}: ${stack}`, err);
    });
  }
}
