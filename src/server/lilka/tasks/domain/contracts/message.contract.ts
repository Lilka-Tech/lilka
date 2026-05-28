import type { TaskStepMessageInput, TaskStepMessageResult } from '../dtos/task.dto';

export abstract class MessageContract {
  abstract generateStepMessage(input: TaskStepMessageInput): Promise<TaskStepMessageResult>;
}
