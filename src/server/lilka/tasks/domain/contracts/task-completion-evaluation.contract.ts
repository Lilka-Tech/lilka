export abstract class TaskCompletionEvaluationContract {
  abstract evaluateCompletedTask(taskId: string): Promise<void>;
}
