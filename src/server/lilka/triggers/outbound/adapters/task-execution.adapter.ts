import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TaskExecutionService } from '@/server/lilka/tasks/domain/services/task-execution.service';
import { TaskExecutionContract } from '../../domain/contracts/task-execution.contract';

@Injectable()
export class TaskExecutionAdapter extends TaskExecutionContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly taskExecution: TaskExecutionService,
  ) {
    super();
  }

  executeSafely(taskId: string): void {
    this.logger.info({ taskId }, 'Executing task safely');
    this.taskExecution.executeSafely(taskId);
  }
}
