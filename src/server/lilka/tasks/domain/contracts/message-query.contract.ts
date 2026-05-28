import type { TaskExecutionMessage } from '../dtos/task-execution.dto';

export abstract class MessageQueryContract {
  abstract queryTaskHistory(taskId: string): Promise<TaskExecutionMessage[]>;
}
