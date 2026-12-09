import { expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectConfigFileService } from '@/server/lilka/projects/domain/services/project-config-file.service';

const logger = { warn() {} } as never;

it('mirrors the project identity into .agents/config.yaml and applies it back', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-project-config-'));
  try {
    const project = { id: 'project-a', name: 'Lilka', description: 'Portable identity', localFolderPath: directory, harnessRepositoryPath: null } as never;
    const service = new ProjectConfigFileService(logger);
    await service.write(project);

    const source = await readFile(join(directory, '.agents', 'config.yaml'), 'utf8');
    expect(source).toContain('name: Lilka');
    expect(source).toContain('description: Portable identity');
    expect(await service.read(project)).toMatchObject({ schema: 1, project: { name: 'Lilka', description: 'Portable identity' } });

    // A checkout on another machine brings a new identity: reconcile applies it once.
    const repository = {
      findAll: async () => [project, { id: 'project-b', name: 'Other', description: null, localFolderPath: null, harnessRepositoryPath: null }],
      update: (id: string, patch: Record<string, unknown>) => Object.assign(project, { id, ...patch }),
    };
    await service.write({ ...(project as object), name: 'Renamed by git' } as never);
    await new ProjectConfigFileService(logger, repository as never).reconcileAll();
    expect((project as { name: string }).name).toBe('Renamed by git');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
