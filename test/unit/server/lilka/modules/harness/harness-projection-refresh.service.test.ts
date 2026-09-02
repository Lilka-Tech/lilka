import { describe, expect, it, mock } from 'bun:test';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/domain/services/harness-projection-refresh.service';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

describe('HarnessProjectionRefreshService', () => {
  it('refreshes only projects whose Harness is already configured', async () => {
    const projects = {
      findAll: mock(async () => [
        { id: 'project-a', localFolderPath: '/workspace/a' },
        { id: 'project-b', localFolderPath: '/workspace/b' },
        { id: 'project-c', localFolderPath: null },
      ]),
    };
    const snapshot = { schemaVersion: 4 };
    const snapshots = { execute: mock(async () => snapshot) };
    const filesystem = { isConfigured: mock(async (root: string) => root === '/workspace/a/.lilka') };
    const location = {
      resolveForProject: mock((project: { localFolderPath: string | null; harnessRepositoryPath?: string | null }) => {
        if (project.harnessRepositoryPath) return { harnessRoot: project.harnessRepositoryPath, mode: 'dedicated' as const };
        if (!project.localFolderPath) throw new Error('no workspace');
        return { harnessRoot: `${project.localFolderPath}/.lilka`, mode: 'project' as const };
      }),
    };
    const migration = { migrateV4: mock(async () => ({ manifest: {}, events: 0 })) };
    const dataSource = { subscribers: [] };
    const service = new HarnessProjectionRefreshService(
      projects as never,
      snapshots as never,
      filesystem as never,
      location as never,
      migration as never,
      dataSource as never,
      createPinoLoggerMock() as never,
    );

    await service.refresh();

    expect(snapshots.execute).toHaveBeenCalledTimes(1);
    expect(snapshots.execute).toHaveBeenCalledWith('project-a');
    expect(migration.migrateV4).toHaveBeenCalledWith('/workspace/a/.lilka', snapshot, 'project-a');
  });
});
