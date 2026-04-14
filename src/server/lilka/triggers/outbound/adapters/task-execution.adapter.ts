import { Injectable, Logger } from '@nestjs/common';
import { TaskExecutionService } from '@/server/lilka/tasks/domain/services/task-execution.service';
import { TaskExecutionContract } from '../../domain/contracts/task-execution.contract';

@Injectable()
export class TaskExecutionAdapter extends TaskExecutionContract {
  private readonly logger = new Logger(TaskExecutionAdapter.name);

  constructor(private readonly taskExecution: TaskExecutionService) {
    super();
  }

  executeSafely(taskId: string): void {
    this.logger.log(`Executing task ${taskId} safely via triggers adapter`);
    this.taskExecution.executeSafely(taskId);
  }
}
