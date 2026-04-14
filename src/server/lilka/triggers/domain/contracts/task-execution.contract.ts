export abstract class TaskExecutionContract {
  abstract executeSafely(taskId: string): void;
}
