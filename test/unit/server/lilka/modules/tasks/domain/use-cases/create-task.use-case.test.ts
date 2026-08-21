import { describe, expect, it } from 'bun:test';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

const loggerStub = { info: () => {}, warn: () => {}, error: () => {} } as any;
const executeStub = { execute: async () => {} } as any;
const agencyServiceStub = {
  queryAgencyById: async () => ({
    id: 'agency-1',
    name: 'Agency',
    steps: [{ id: 'step-1', order: 0, agent: { id: 'agent-1', name: 'Writer' } }],
  }),
} as any;
const stepPrepStub = {
  prepareExecutableSteps: (steps: unknown[]) => steps,
  rootExecutableSteps: (steps: unknown[]) => steps,
} as any;

describe('CreateTaskUseCase', () => {
  it('creates a task via the repository', async () => {
    const created = { id: 't-1', type: 'raw', dependsOnTaskId: null };
    const useCase = new CreateTaskUseCase({ create: async () => created } as any, executeStub, agencyServiceStub, stepPrepStub, loggerStub);

    const result = await useCase.execute({ type: 'raw', input: 'hello' } as any);
    expect(result).toEqual(created as any);
  });

  it('returns null when creation fails', async () => {
    const useCase = new CreateTaskUseCase({ create: async () => null } as any, executeStub, agencyServiceStub, stepPrepStub, loggerStub);

    const result = await useCase.execute({ type: 'raw' } as any);
    expect(result).toBeNull();
  });

  it('maps stepId to startStepId when creating agency tasks', async () => {
    let captured: Record<string, unknown> | null = null;
    const useCase = new CreateTaskUseCase(
      {
        create: async (data: Record<string, unknown>) => {
          captured = data;
          return { id: 't-1', ...data };
        },
      } as any,
      executeStub,
      agencyServiceStub,
      stepPrepStub,
      loggerStub,
    );

    await useCase.execute({ type: TaskType.AGENCY, agencyId: 'agency-1', stepId: 'step-2' } as any);
    expect(captured?.startStepId).toBe('step-2');
  });

  it('inherits project scope from the parent task for autonomous child tasks', async () => {
    let captured: Record<string, unknown> | null = null;
    const useCase = new CreateTaskUseCase(
      {
        findById: async () => ({ id: 'parent-task', projectId: 'project-1' }),
        create: async (data: Record<string, unknown>) => {
          captured = data;
          return { id: 'child-task', ...data };
        },
      } as any,
      executeStub,
      agencyServiceStub,
      stepPrepStub,
      loggerStub,
    );

    await useCase.execute({ type: TaskType.RAW, spawnedByTaskId: 'parent-task' } as any);
    expect(captured?.projectId).toBe('project-1');
  });

  it('inherits worktree continuity from a parent even when the child omits worktree flags', async () => {
    let captured: Record<string, any> | null = null;
    const useCase = new CreateTaskUseCase(
      {
        findById: async () => ({
          id: 'parent-task',
          status: 'completed',
          useWorktree: true,
          context: { currentPath: '/repo' },
          worktreeBaseBranch: 'main',
          worktreeCompletionAction: 'none',
        }),
        create: async (data: Record<string, unknown>) => {
          captured = data;
          return { id: 'child-task', ...data };
        },
      } as any,
      executeStub,
      agencyServiceStub,
      stepPrepStub,
      loggerStub,
    );

    await useCase.execute({ type: TaskType.RAW, spawnedByTaskId: 'parent-task', autoStart: false } as any);

    expect(captured).toMatchObject({
      useWorktree: true,
      workspaceStrategy: 'inherit',
      context: { currentPath: '/repo' },
      worktreeBaseBranch: 'main',
    });
  });

  it('inherits the owning conversation workspace for tasks created from chat', async () => {
    let captured: Record<string, any> | null = null;
    const useCase = new CreateTaskUseCase(
      {
        create: async (data: Record<string, unknown>) => {
          captured = data;
          return { id: 'child-task', ...data };
        },
      } as any,
      executeStub,
      agencyServiceStub,
      stepPrepStub,
      loggerStub,
      { initializeTask: async (task: unknown) => task } as any,
      { findOne: async () => ({ id: 'project-1', localFolderPath: '/repo' }) } as any,
      {
        resolve: async () => ({
          lineage: { id: 'lineage-1', continuationHeadSha: 'head-1' },
          worktreePath: '/repo/.lilka-worktrees/conversations/c-1',
        }),
      } as any,
    );

    await useCase.execute({ type: TaskType.RAW, projectId: 'project-1', conversationId: 'conversation-1', autoStart: false } as any);

    expect(captured).toMatchObject({
      useWorktree: true,
      workspaceStrategy: 'inherit',
      workspaceLineageId: 'lineage-1',
      workspaceBaseSha: 'head-1',
      context: { currentPath: '/repo/.lilka-worktrees/conversations/c-1' },
    });
  });

  it('starts an autonomous child on the active parent worktree without adding a dependency', async () => {
    let captured: Record<string, any> | null = null;
    const useCase = new CreateTaskUseCase(
      {
        findById: async () => ({
          id: 'parent-task',
          projectId: 'project-1',
          status: 'running',
          useWorktree: true,
          workspaceLineageId: 'lineage-1',
          workspaceBaseSha: 'session-initial',
          context: { currentPath: '/repo' },
        }),
        create: async (data: Record<string, unknown>) => {
          captured = data;
          return { id: 'child-task', ...data };
        },
      } as any,
      executeStub,
      agencyServiceStub,
      stepPrepStub,
      loggerStub,
      { initializeTask: async (task: unknown) => task } as any,
      { findOne: async () => ({ id: 'project-1', localFolderPath: '/repo' }) } as any,
    );

    await useCase.execute({ type: TaskType.RAW, spawnedByTaskId: 'parent-task', autoStart: false } as any);

    expect(captured).toMatchObject({
      workspaceLineageId: 'lineage-1',
      workspaceBaseSha: 'session-initial',
      workspaceStrategy: 'inherit',
    });
    expect(captured?.dependsOnTaskId).toBeUndefined();
  });

  it('rejects agency tasks without executable steps', async () => {
    const useCase = new CreateTaskUseCase(
      { create: async () => ({ id: 't-1' }) } as any,
      executeStub,
      {
        queryAgencyById: async () => ({ id: 'agency-1', name: 'Empty Agency', steps: [{ id: 'step-1', order: 0, name: 'Placeholder' }] }),
      } as any,
      {
        prepareExecutableSteps: (steps: unknown[]) => steps,
        rootExecutableSteps: () => [],
      } as any,
      loggerStub,
    );

    await expect(useCase.execute({ type: TaskType.AGENCY, agencyId: 'agency-1' } as any)).rejects.toThrow(/no executable steps/i);
  });
});
