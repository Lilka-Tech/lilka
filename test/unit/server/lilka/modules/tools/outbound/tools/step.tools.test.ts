import { describe, expect, it, mock } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { StepTools } from '@/server/lilka/tools/outbound/tools/lilka/step.tools';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function makeStepTools() {
  const registeredTools = new Map<string, { execute: (args: Record<string, unknown>) => Promise<unknown> }>();
  const registry = {
    register: mock((name: string, definition: { execute: (args: Record<string, unknown>) => Promise<unknown> }) => {
      registeredTools.set(name, definition);
    }),
  };
  const createStepUseCase = {
    execute: mock(async (data: { name: string; parentId?: string }) => ({
      id: data.parentId ? 'branch-1' : 'parent-1',
      name: data.name,
    })),
  };
  const updateStepUseCase = { execute: mock(async (_data: Record<string, unknown>) => ({ id: 'parent-1', name: 'Paralelo' })) };
  const queryStepByIdUseCase = { execute: mock(async () => null) };
  const queryStepsByAgencyUseCase = { execute: mock(async () => []) };
  const deleteStepUseCase = { execute: mock(async () => undefined) };
  const tools = new StepTools(
    registry as never,
    queryStepByIdUseCase as never,
    queryStepsByAgencyUseCase as never,
    createStepUseCase as never,
    updateStepUseCase as never,
    deleteStepUseCase as never,
    new WorkspaceToolsMappers(),
  );
  tools.registerAll();
  return {
    createStepUseCase,
    updateStepUseCase,
    queryStepByIdUseCase,
    registeredTools,
  };
}

describe('StepTools', () => {
  it('separates trusted principal metadata from strict public step input without relaxing validation', async () => {
    const { registeredTools, updateStepUseCase, queryStepByIdUseCase } = makeStepTools();
    const id = '3747eeaa-79b5-41f9-a90e-c0699ba1d792';
    const projectId = '0878414c-0e27-4d96-b7b5-0c7bfbbf7fba';
    queryStepByIdUseCase.execute.mockResolvedValue({ id, agencyId: 'agency-qa', agency: { projectId } } as never);
    const dispatcher = new WorkspaceToolDispatcher(
      createPinoLoggerMock() as never,
      {
        values: () => [...registeredTools.values()],
      } as never,
    );
    const scope = { projectId, memoryPrincipal: 'trusted-principal' };
    const input = { id, allowedNextStepIds: ['7bbc21ed-9341-4292-929d-d20a1cc9887c'] };
    const success = await dispatcher.execute('update_step', input, undefined, scope);
    expect(success).not.toMatchObject({ success: false });
    expect(updateStepUseCase.execute).toHaveBeenCalledTimes(1);
    expect(updateStepUseCase.execute.mock.calls[0]?.[0]).not.toHaveProperty('__activeMemoryPrincipal');
    const invalid = await dispatcher.execute('update_step', { ...input, unexpected: true }, undefined, scope);
    expect(invalid).toMatchObject({ success: false });
    expect(updateStepUseCase.execute).toHaveBeenCalledTimes(1);
    const foreign = await dispatcher.execute('update_step', input, undefined, { ...scope, projectId: 'foreign-project' });
    expect(foreign).toMatchObject({ success: false });
    expect(updateStepUseCase.execute).toHaveBeenCalledTimes(1);
  });
  it('registers create_parallel_step in the workspace catalog', () => {
    const { registeredTools } = makeStepTools();
    expect(registeredTools.has('create_parallel_step')).toBe(true);
    expect(registeredTools.has('add_parallel_step')).toBe(true);
  });

  it('create_parallel_step creates the parent and configures parallel branches', async () => {
    const { createStepUseCase, updateStepUseCase, registeredTools } = makeStepTools();
    const result = await registeredTools.get('create_parallel_step')!.execute({
      agencyId: 'agency-1',
      parallelTasks: [
        { name: 'Branch A', description: 'Do A', agentId: 'agent-a' },
        { name: 'Branch B', description: 'Do B', agentId: 'agent-b' },
      ],
    });

    expect(createStepUseCase.execute).toHaveBeenCalledWith({
      agencyId: 'agency-1',
      name: 'Paralelo',
      allowedNextStepIds: undefined,
    });
    expect(updateStepUseCase.execute).toHaveBeenCalledWith({
      id: 'parent-1',
      parallelTasks: [
        { name: 'Branch A', description: 'Do A', agentId: 'agent-a' },
        { name: 'Branch B', description: 'Do B', agentId: 'agent-b' },
      ],
    });
    expect(result).toMatchObject({ id: 'parent-1', name: 'Paralelo' });
  });

  it('create_parallel_step rejects fewer than two branches', async () => {
    const { registeredTools } = makeStepTools();
    await expect(
      registeredTools.get('create_parallel_step')!.execute({
        agencyId: 'agency-1',
        parallelTasks: [{ name: 'Only one', description: 'Nope', agentId: 'agent-a' }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('add_parallel_step requires an executor', async () => {
    const { registeredTools } = makeStepTools();
    await expect(
      registeredTools.get('add_parallel_step')!.execute({
        agencyId: 'agency-1',
        parentStepId: 'parent-1',
        name: 'Branch',
      }),
    ).rejects.toThrow(/agentId or subAgencyId/i);
  });

  it('add_parallel_step creates a branch with an assigned agent', async () => {
    const { createStepUseCase, registeredTools } = makeStepTools();
    const result = await registeredTools.get('add_parallel_step')!.execute({
      agencyId: 'agency-1',
      parentStepId: 'parent-1',
      name: 'Branch A',
      agentId: 'agent-a',
      description: 'Handle frontend',
    });

    expect(createStepUseCase.execute).toHaveBeenCalledWith({
      agencyId: 'agency-1',
      name: 'Branch A',
      parentId: 'parent-1',
      agentId: 'agent-a',
      subAgencyId: undefined,
      description: 'Handle frontend',
    });
    expect(result).toMatchObject({ id: 'branch-1', name: 'Branch A', success: true });
  });
});
