import type { TaskStepMessageInput, TaskStepMessageResult } from '../types/task.types';

export abstract class MessageContract {
  abstract generateStepMessage(input: TaskStepMessageInput): Promise<TaskStepMessageResult>;
}
