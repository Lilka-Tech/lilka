import type { StepExecutionRecord } from '../types/task.types';

export const TASK_INTERRUPTED_BY_RESTART_MESSAGE =
  'A execução foi interrompida porque o servidor reiniciou. Execute a task novamente para retomar.';

export const TASK_INTERRUPTED_NO_EXECUTOR_MESSAGE = 'Execução interrompida: nenhum processo ativo encontrou esta task.';

export function canAutoResumeTaskAfterRestart(task: {
  stepExecutions?: StepExecutionRecord[] | null;
  completedStepIds?: string[] | null;
}): boolean {
  if ((task.completedStepIds?.length ?? 0) > 0) return false;

  const executions = task.stepExecutions ?? [];
  if (executions.length === 0) return true;

  return executions.every((record) => record.status === 'running');
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
