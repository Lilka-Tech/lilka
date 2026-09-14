import { describe, expect, it, mock } from 'bun:test';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TaskExecutionAdapter } from '@/server/lilka/triggers/outbound/adapters/task-execution.adapter';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskExecutionAdapter', () => {
  it('creates agent trigger tasks without auto-starting them', async () => {
    const createTask = mock(async () => ({ task: { id: 'task-1' }, cloudTask: null }));
    const executeTask = mock(async () => {});
    const moduleRef = {
      get: mock((token) => (token === CreateTaskUseCase ? { execute: createTask } : { execute: executeTask })),
    };
    const adapter = new TaskExecutionAdapter(createPinoLoggerMock() as any, moduleRef as any);

    const [task, error] = await adapter.createAgentTask('agent-1', 'input');

    expect(error).toBeNull();
    expect(task).toEqual({ id: 'task-1' });
    expect(moduleRef.get).toHaveBeenCalledWith(CreateTaskUseCase, { strict: false });
    expect(createTask).toHaveBeenCalledWith({ type: TaskType.AGENT, agentId: 'agent-1', input: 'input', autoStart: false });
  });

  it('creates agency trigger tasks without auto-starting them', async () => {
    const createTask = mock(async () => ({ task: { id: 'task-1' }, cloudTask: null }));
    const executeTask = mock(async () => {});
    const moduleRef = {
      get: mock((token) => (token === ExecuteTaskUseCase ? { execute: executeTask } : { execute: createTask })),
    };
    const adapter = new TaskExecutionAdapter(createPinoLoggerMock() as any, moduleRef as any);

    const [task, error] = await adapter.createAgencyTask('agency-1', 'input');

    expect(error).toBeNull();
    expect(task).toEqual({ id: 'task-1' });
    expect(moduleRef.get).toHaveBeenCalledWith(CreateTaskUseCase, { strict: false });
    expect(createTask).toHaveBeenCalledWith({
      type: TaskType.AGENCY,
      agencyId: 'agency-1',
      input: 'input',
      autoStart: false,
      executionVenue: 'local',
    });
  });
});
