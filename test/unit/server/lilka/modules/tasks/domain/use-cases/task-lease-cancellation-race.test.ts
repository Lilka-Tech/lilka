import { expect, it, mock } from 'bun:test';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';

it('preserves cancellation when heartbeat observes terminal state before the abort signal', async () => {
  const service = Object.create(ExecuteTaskUseCase.prototype) as any;
  const controller = new AbortController();
  service.repo = { findById: async () => ({ status: 'cancelled' }) };
  service.abortRegistry = { abort: mock(() => controller.abort()), abortWithFailure: mock(() => {}) };
  await service.handleLostExecutionLease('task', controller);
  expect(service.abortRegistry.abort).toHaveBeenCalledWith('task');
  expect(service.abortRegistry.abortWithFailure).not.toHaveBeenCalled();
});

it('still fails a lost lease for a running or missing task', async () => {
  for (const current of [{ status: 'running', executionRunnerId: 'another-runner' }, null]) {
    const service = Object.create(ExecuteTaskUseCase.prototype) as any;
    service.repo = { findById: async () => current };
    service.abortRegistry = { abort: mock(() => {}), abortWithFailure: mock(() => {}) };
    await service.handleLostExecutionLease('task', new AbortController());
    expect(service.abortRegistry.abortWithFailure).toHaveBeenCalledWith('task', 'Task execution lease was lost');
    expect(service.abortRegistry.abort).not.toHaveBeenCalled();
  }
});

it('does not overwrite an abort that arrives while reading current task state', async () => {
  const service = Object.create(ExecuteTaskUseCase.prototype) as any;
  const controller = new AbortController();
  service.repo = {
    findById: async () => {
      controller.abort();
      return { status: 'running' };
    },
  };
  service.abortRegistry = { abort: mock(() => {}), abortWithFailure: mock(() => {}) };
  await service.handleLostExecutionLease('task', controller);
  expect(service.abortRegistry.abortWithFailure).not.toHaveBeenCalled();
  expect(service.abortRegistry.abort).not.toHaveBeenCalled();
});
