import { describe, expect, it, mock } from 'bun:test';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

function createRepoMock() {
  const created = {
    id: '00000000-0000-4000-8000-000000000501',
    name: 'Demo Project',
    emoji: null,
    description: null,
    localFolderPath: null,
    visibility: ProjectVisibility.PRIVATE,
    ownerId: null,
    remoteVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  return {
    findAll: async () => [],
    create: async () => created,
    findById: async () => created,
  } as any;
}

describe('CreateProjectUseCase lilkagent permissions seeding', () => {
  it('runs permissionsSeeder.seedForProject immediately after systemSeed.seedForProject', async () => {
    const order: string[] = [];
    const systemSeed = {
      seedForProject: mock(async (projectId: string) => {
        order.push(`systemSeed:${projectId}`);
      }),
    };
    const permissionsSeeder = {
      seedForProject: mock(async (projectId: string) => {
        order.push(`permissionsSeeder:${projectId}`);
      }),
    };
    const hookDefaults = {
      ensureProjectDefaults: mock(async (projectId: string) => {
        order.push(`hookDefaults:${projectId}`);
      }),
    };

    const useCase = new CreateProjectUseCase(
      createPinoLoggerMock() as any,
      createRepoMock(),
      undefined,
      undefined,
      undefined,
      hookDefaults as any,
      systemSeed as any,
      undefined,
      permissionsSeeder,
    );

    const [project, error] = await useCase.execute({ name: 'Demo Project' });

    expect(error).toBeNull();
    expect(project?.id).toBe('00000000-0000-4000-8000-000000000501');
    expect(order).toEqual([
      'systemSeed:00000000-0000-4000-8000-000000000501',
      'permissionsSeeder:00000000-0000-4000-8000-000000000501',
      'hookDefaults:00000000-0000-4000-8000-000000000501',
    ]);
  });

  it('logs and continues project creation if permissionsSeeder fails', async () => {
    const logger = createPinoLoggerMock() as any;
    const permissionsSeeder = {
      seedForProject: mock(async () => {
        throw new Error('Transient DB error');
      }),
    };

    const useCase = new CreateProjectUseCase(logger, createRepoMock(), undefined, undefined, undefined, undefined, undefined, undefined, permissionsSeeder);

    const [project, error] = await useCase.execute({ name: 'Demo Project' });
    expect(error).toBeNull();
    expect(project?.name).toBe('Demo Project');
    expect(permissionsSeeder.seedForProject).toHaveBeenCalledTimes(1);
  });
});
