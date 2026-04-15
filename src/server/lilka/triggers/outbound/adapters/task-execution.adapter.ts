import { Injectable } from '@nestjs/common';
import { TaskExecutionService } from '@/server/lilka/tasks/domain/services/task-execution.service';
import { TaskExecutionContract } from '../../domain/contracts/task-execution.contract';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class TaskExecutionAdapter extends TaskExecutionContract {
  constructor(private readonly logger: PinoLogger, private readonly taskExecution: TaskExecutionService) {
    super();
    this.logger.setContext(TaskExecutionAdapter.name);
  }

  executeSafely(taskId: string): void {
    this.logger.info(`Executing task ${taskId} safely via triggers adapter`);
    this.taskExecution.executeSafely(taskId);
  }
}
