import { describe, expect, it } from 'bun:test';
import {
  isTaskCancelledError,
  TASK_CANCELLED_ERROR_CODE,
  TASK_CANCELLED_ERROR_MESSAGE,
  TaskCancelledError,
} from '@/server/lilka/tasks/domain/errors/task-cancelled.error';

describe('TaskCancelledError', () => {
  it('should have the correct error name', () => {
    const error = new TaskCancelledError();
    expect(error.name).toBe('TaskCancelledError');
  });

  it('should have the correct message', () => {
    const error = new TaskCancelledError();
    expect(error.message).toBe(TASK_CANCELLED_ERROR_MESSAGE);
  });

  it('should have the correct code', () => {
    const error = new TaskCancelledError();
    expect(error.code).toBe(TASK_CANCELLED_ERROR_CODE);
  });
});

describe('isTaskCancelledError', () => {
  it('should return true for TaskCancelledError instances', () => {
    const error = new TaskCancelledError();
    expect(isTaskCancelledError(error)).toBe(true);
  });

  it('should return true for Error objects with TaskCancelledError name', () => {
    const error = new Error('Task cancelled by user');
    error.name = 'TaskCancelledError';
    expect(isTaskCancelledError(error)).toBe(true);
  });

  it('should return true for objects with matching code property', () => {
    const error = { code: TASK_CANCELLED_ERROR_CODE } as unknown;
    expect(isTaskCancelledError(error)).toBe(true);
  });

  it('should return false for regular Error objects', () => {
    const error = new Error('Some other error');
    expect(isTaskCancelledError(error)).toBe(false);
  });

  it('should return false for null', () => {
    expect(isTaskCancelledError(null)).toBe(false);
  });

  it('should return false for undefined', () => {
    expect(isTaskCancelledError(undefined)).toBe(false);
  });

  it('should return false for strings', () => {
    expect(isTaskCancelledError('error message')).toBe(false);
  });

  it('should return false for numbers', () => {
    expect(isTaskCancelledError(42)).toBe(false);
  });

  it('should return false for empty objects', () => {
    expect(isTaskCancelledError({})).toBe(false);
  });

  it('should return false for objects with different code', () => {
    const error = { code: 'SOME_OTHER_CODE' } as unknown;
    expect(isTaskCancelledError(error)).toBe(false);
  });

  it('should return false for objects with code but wrong value', () => {
    const error = { code: 'TASK_FAILED' } as unknown;
    expect(isTaskCancelledError(error)).toBe(false);
  });

  it('should return false for arrays', () => {
    expect(isTaskCancelledError([1, 2, 3])).toBe(false);
  });
});
