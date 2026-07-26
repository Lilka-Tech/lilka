import type { StepExecutionRecord } from '../types/task.types';

export const TASK_INTERRUPTED_BY_RESTART_MESSAGE = 'A execução foi interrompida porque o servidor reiniciou. Execute a task novamente para retomar.';

export const TASK_INTERRUPTED_NO_EXECUTOR_MESSAGE = 'Execução interrompida: nenhum processo ativo encontrou esta task.';

/** Orphaned running tasks can always be re-dispatched; partial progress is preserved separately. */
export function canAutoResumeTaskAfterRestart(_task: {
  stepExecutions?: StepExecutionRecord[] | null;
  completedStepIds?: string[] | null;
}): boolean {
  return true;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
