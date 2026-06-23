export abstract class BoardTaskLifecycleContract {
  abstract findByExecutionTaskId(executionTaskId: string): Promise<{ id: string; title: string; status: string } | null>;
  abstract updateStatus(id: string, status: string): Promise<void>;
}
