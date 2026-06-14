import { describe, expect, it, mock } from 'bun:test';
import { TaskExecutionAdapter } from '@/server/lilka/triggers/outbound/adapters/task-execution.adapter';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskExecutionAdapter', () => {
  it('creates agent trigger tasks without auto-starting them', async () => {
    const createTask = mock(async () => ({ id: 'task-1' }));
    const adapter = new TaskExecutionAdapter(createPinoLoggerMock() as any, { execute: createTask } as any, { execute: mock(async () => {}) } as any);

    const [task, error] = await adapter.createAgentTask('agent-1', 'input');

    expect(error).toBeNull();
    expect(task).toEqual({ id: 'task-1' });
    expect(createTask).toHaveBeenCalledWith({ type: TaskType.AGENT, agentId: 'agent-1', input: 'input', autoStart: false });
  });

  it('creates agency trigger tasks without auto-starting them', async () => {
    const createTask = mock(async () => ({ id: 'task-1' }));
    const adapter = new TaskExecutionAdapter(createPinoLoggerMock() as any, { execute: createTask } as any, { execute: mock(async () => {}) } as any);

    const [task, error] = await adapter.createAgencyTask('agency-1', 'input');

    expect(error).toBeNull();
    expect(task).toEqual({ id: 'task-1' });
    expect(createTask).toHaveBeenCalledWith({ type: TaskType.AGENCY, agencyId: 'agency-1', input: 'input', autoStart: false });
  });
});
