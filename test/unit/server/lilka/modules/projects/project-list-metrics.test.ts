import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectRouter } from '@/server/lilka/projects/inbound/routers/project.router';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { UUID } from '@/server/shared/types/uuid';

describe('ProjectRouter.queryProjects metrics', () => {
  let ds: DataSource;

  beforeEach(async () => {
    ds = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [path.join(process.cwd(), 'src/server/lilka/**/*.entity.ts')],
      synchronize: true,
    });
    await ds.initialize();
  });

  afterEach(async () => {
    if (ds?.isInitialized) await ds.destroy();
  });

  it('aggregates linesCount, tasksCount, subprojectPaths, and lastActivityAt per project', async () => {
    const projectRepo = ds.getRepository(ProjectEntity);
    const agencyRepo = ds.getRepository(AgencyEntity);
    const taskRepo = ds.getRepository(TaskEntity);
    const convRepo = ds.getRepository(ConversationEntity);

    const linkedAgency = await agencyRepo.save(
      agencyRepo.create({
        name: 'Shared Line',
        description: 'Linked externally',
      }),
    );

    const project = await projectRepo.save(
      projectRepo.create({
        name: 'Lilka App',
        localFolderPath: '/tmp/lilka-app',
        linkedAgencyIds: [linkedAgency.id],
        subprojects: [{ path: 'packages/web', name: 'web' }],
      }),
    );

    const ownedAgency = await agencyRepo.save(
      agencyRepo.create({
        name: 'Project Line',
        description: 'Owned by project',
        projectId: project.id as UUID,
      }),
    );

    await taskRepo.save(
      taskRepo.create({
        type: TaskType.RAW,
        status: TaskStatus.COMPLETED,
        input: 'Active task',
        projectId: project.id,
        agencyId: ownedAgency.id,
      }),
    );
    await taskRepo.save(
      taskRepo.create({
        type: TaskType.RAW,
        status: TaskStatus.COMPLETED,
        input: 'Archived task should not count',
        projectId: project.id,
        archivedAt: new Date(),
      }),
    );

    const futureDate = new Date(Date.now() + 60_000);
    const conv = await convRepo.save(
      convRepo.create({
        title: 'Recent chat',
        kind: ConversationKind.AGENT,
        surface: ConversationSurface.CHAT,
        projectId: project.id as UUID,
      }),
    );
    await convRepo.update({ id: conv.id }, { updatedAt: futureDate });

    const router = Object.assign(Object.create(ProjectRouter.prototype), {
      logger: { info: () => undefined, debug: () => undefined },
      queryProjectsUseCase: { execute: async () => [project] },
      dataSource: ds,
    }) as ProjectRouter;

    const list = await router.queryProjects();
    expect(list).toHaveLength(1);
    const item = list[0]!;
    expect(item.linesCount).toBe(2);
    expect(item.tasksCount).toBe(1);
    expect(item.subprojectPaths).toEqual(['packages/web']);
    expect(Date.parse(item.lastActivityAt ?? '')).toBeGreaterThanOrEqual(futureDate.getTime() - 1000);
  });
});
