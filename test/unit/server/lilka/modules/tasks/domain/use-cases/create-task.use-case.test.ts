import { describe, expect, it } from 'bun:test';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as any;
const executor = { execute: async () => {} } as any;
const agencies = { queryAgencyById: async () => ({ id: 'agency-1', name: 'Agency', steps: [{ id: 'step-1', agent: { id: 'agent-1' } }] }) } as any;
const steps = { prepareExecutableSteps: (value: unknown[]) => value, rootExecutableSteps: (value: unknown[]) => value } as any;
const projects = { findOne: async () => null } as any;
const roots = { getActiveRoot: async () => ({ id: 'root-principal' }) } as any;
const readiness = { assertReady: async () => {} } as any;

function create(repository: any) {
  return new CreateTaskUseCase(repository, executor, agencies, steps, logger, projects, roots, readiness);
}

describe('CreateTaskUseCase', () => {
  it('resolves the active TIG Root for a project and checks readiness', async () => {
    const calls: string[] = [];
    let captured: any;
    const useCase = new CreateTaskUseCase(
      { create: async (input: any) => { captured = input; return { id: 'task-1', ...input }; } } as any,
      executor, agencies, steps, logger, projects,
      { getActiveRoot: async (projectId: string) => { calls.push(projectId); return { id: 'root-1' }; } } as any,
      { assertReady: async () => { calls.push('ready'); } } as any,
    );
    await useCase.execute({ type: TaskType.RAW, projectId: 'project-1', autoStart: false } as any);
    expect(calls).toEqual(['ready', 'project-1']);
    expect(captured.tigRootId).toBe('root-1');
  });

  it('inherits project and TIG Root from its parent scope', async () => {
    let captured: any;
    const useCase = create({
      findById: async () => ({ id: 'parent', projectId: 'project-1', tigRootId: 'root-parent' }),
      create: async (input: any) => { captured = input; return { id: 'child', ...input }; },
    });
    await useCase.execute({ type: TaskType.RAW, spawnedByTaskId: 'parent', autoStart: false } as any);
    expect(captured).toMatchObject({ projectId: 'project-1', tigRootId: 'root-parent' });
  });

  it('maps stepId and rejects agencies without executable steps', async () => {
    let captured: any;
    const mapped = create({ create: async (input: any) => { captured = input; return { id: 'task-1', ...input }; } });
    await mapped.execute({ type: TaskType.AGENCY, agencyId: 'agency-1', stepId: 'step-2', autoStart: false } as any);
    expect(captured.startStepId).toBe('step-2');
    const empty = new CreateTaskUseCase(
      { create: async () => ({ id: 'task-1' }) } as any, executor,
      { queryAgencyById: async () => ({ id: 'agency-1', name: 'Empty', steps: [] }) } as any,
      { prepareExecutableSteps: (value: unknown[]) => value, rootExecutableSteps: () => [] } as any,
      logger, projects, roots, readiness,
    );
    await expect(empty.execute({ type: TaskType.AGENCY, agencyId: 'agency-1' } as any)).rejects.toThrow(/no executable steps/i);
  });
});
