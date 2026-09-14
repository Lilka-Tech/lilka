import { describe, expect, it } from 'bun:test';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { TaskRepositoryAdapter } from '@/server/lilka/tasks/outbound/adapters/task.repository.adapter';
import { createTriggerExecutionEnvelope } from '@/server/lilka/triggers/domain/types/trigger-execution.types';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('TaskRepositoryAdapter', () => {
  it('finds all tasks with agency relation', async () => {
    let capturedArgs: any;

    const repo = new TaskRepositoryAdapter(
      createPinoLoggerMock() as any,
      {
        find: async (args: any) => {
          capturedArgs = args;
          return [];
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
    );

    await repo.findAll();
    expect(capturedArgs.relations).toContain('agency');
  });

  it('finds tasks by status', async () => {
    let capturedWhere: any;

    const repo = new TaskRepositoryAdapter(
      createPinoLoggerMock() as any,
      {
        find: async (args: any) => {
          capturedWhere = args;
          return [];
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
    );

    await repo.findByStatus(TaskStatus.PENDING);
    expect(capturedWhere.where.status).toBe(TaskStatus.PENDING);
  });

  it('filters tasks by project boundary', async () => {
    let capturedWhere: any;
    const repo = new TaskRepositoryAdapter(
      createPinoLoggerMock() as any,
      {
        find: async (args: any) => {
          capturedWhere = args;
          return [];
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
    );

    await repo.findAll({ projectId: 'project-123' });
    expect(capturedWhere.where.projectId).toBe('project-123');
  });
});

describe('trigger provenance persistence', () => {
  const provenance = createTriggerExecutionEnvelope({
    triggerId: 'owned-trigger',
    type: TriggerType.FILE_WATCH,
    projectId: 'owned-project',
    source: { filePath: '/owned-project/source.txt' },
  });
  function fixture() {
    const rows = new Map<string, any>();
    const persist = (value: any) => {
      const row = JSON.parse(JSON.stringify({ id: `task-${rows.size}`, ...value }));
      rows.set(row.id, row);
      return row;
    };
    const logger = createPinoLoggerMock() as any;
    const repository = new TaskRepositoryAdapter(logger, {
      create: (value: any) => value,
      save: async (value: any) => (Array.isArray(value) ? value.map(persist) : persist(value)),
      findOne: async ({ where }: any) => rows.get(where.id) ?? null,
      find: async () => [...rows.values()],
    } as any);
    return { repository, logger };
  }
  it('preserves source identity through task creation and repository reload', async () => {
    const { repository, logger } = fixture();
    const useCase = new CreateTaskUseCase(
      repository,
      { execute: async () => {} } as any,
      {} as any,
      {} as any,
      logger,
      { findOne: async () => ({ localFolderPath: '/owned-project' }) } as any,
      { currentSelection: async () => null } as any,
    );
    const { task } = await useCase.execute({
      type: TaskType.AGENT,
      agentId: 'curator',
      projectId: 'owned-project',
      triggerExecution: provenance,
      autoStart: false,
    });
    expect(task?.triggerExecution).toEqual(provenance);
    expect((await repository.findById(task!.id))?.triggerExecution).toEqual(provenance);
  });
  it('keeps provenance on batch creation without inventing it for ordinary tasks', async () => {
    const { repository } = fixture();
    const tasks = await repository.createMany([
      { type: TaskType.AGENT, projectId: 'owned-project', triggerExecution: provenance },
      { type: TaskType.AGENT, projectId: 'owned-project' },
    ]);
    expect(tasks[0]?.triggerExecution).toEqual(provenance);
    expect(tasks[1]?.triggerExecution).toBeNull();
  });
});
