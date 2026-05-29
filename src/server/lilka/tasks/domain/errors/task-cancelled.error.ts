export const TASK_CANCELLED_ERROR_CODE = 'TASK_CANCELLED';
export const TASK_CANCELLED_ERROR_MESSAGE = 'Task cancelled by user';

export class TaskCancelledError extends Error {
  readonly code = TASK_CANCELLED_ERROR_CODE;

  constructor() {
    super(TASK_CANCELLED_ERROR_MESSAGE);
    this.name = 'TaskCancelledError';
  }
}

export function isTaskCancelledError(error: unknown): error is TaskCancelledError {
  return (
    error instanceof TaskCancelledError ||
    (error instanceof Error && error.name === 'TaskCancelledError') ||
    (typeof error === 'object' && error !== null && 'code' in error && error.code === TASK_CANCELLED_ERROR_CODE)
  );
}
