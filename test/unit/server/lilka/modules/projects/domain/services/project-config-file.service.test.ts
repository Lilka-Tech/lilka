import { expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectConfigFileService } from '@/server/lilka/projects/domain/services/project-config-file.service';

it('persists project subprojects strictly in SQLite without writing .agents/config.yaml', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-project-config-'));
  try {
    const project = {
      id: 'project-a',
      name: 'Lilka',
      description: 'SQLite-only project config',
      localFolderPath: directory,
      harnessRepositoryPath: null,
      subprojects: null as unknown,
    };
    const repository = {
      findById: async (id: string) => (id === project.id ? project : null),
      update: async (_id: string, patch: Record<string, unknown>) => Object.assign(project, patch),
    };
    const service = new ProjectConfigFileService(repository as never);

    expect(await service.readSubprojects(project as never)).toEqual([]);

    const saved = await service.writeSubprojects(project as never, [
      { id: 'api', name: 'API', path: 'apps/api' },
      { id: 'web', name: 'Web', path: 'apps/web' },
    ]);
    expect(saved).toHaveLength(2);
    expect(await service.readSubprojects(project as never)).toEqual([
      { id: 'api', name: 'API', path: 'apps/api' },
      { id: 'web', name: 'Web', path: 'apps/web' },
    ]);
    expect(existsSync(join(directory, '.agents', 'config.yaml'))).toBe(false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
