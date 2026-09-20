import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { stringify } from 'yaml';
import type { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { inspectProjectHarnessWorkspaceTransition } from '@/server/lilka/projects/domain/services/project-harness-workspace-transition.service';
import { ProjectWorkspacePolicyService } from '@/server/lilka/projects/domain/services/project-workspace-policy.service';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';

const temporaryDirectories: string[] = [];
const execFileAsync = promisify(execFile);

async function workspace(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-harness-transition-'));
  temporaryDirectories.push(directory);
  return directory;
}

async function gitWorkspace(): Promise<string> {
  const directory = await workspace();
  await execFileAsync('git', ['init'], { cwd: directory });
  return directory;
}

async function writeHarness(root: string, originId: string): Promise<string> {
  const harnessRoot = join(root, '.agents');
  await mkdir(harnessRoot, { recursive: true });
  await writeFile(
    join(harnessRoot, 'manifest.yaml'),
    stringify({
      schemaVersion: 2,
      project: { id: 'portable-project', originId, name: 'Project' },
      resources: {},
      trust: { executableChanges: 'review-required', externalLinks: 'review-required' },
    }),
  );
  return harnessRoot;
}

describe('inspectProjectHarnessWorkspaceTransition', () => {
  afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  it('reports a configured embedded Harness left at the previous project root', async () => {
    const previous = await workspace();
    const next = await workspace();
    const previousHarness = await writeHarness(previous, 'project-1');

    await expect(
      inspectProjectHarnessWorkspaceTransition(
        { id: 'project-1', localFolderPath: previous, harnessRepositoryPath: null },
        { localFolderPath: next, harnessRepositoryPath: null },
      ),
    ).resolves.toEqual({ orphanedHarnessPath: await realpath(previousHarness), locationChanged: true });
  });

  it('allows an embedded Harness with matching provenance', async () => {
    const previous = await workspace();
    const next = await workspace();
    await writeHarness(next, 'project-1');

    await expect(
      inspectProjectHarnessWorkspaceTransition(
        { id: 'project-1', localFolderPath: previous, harnessRepositoryPath: null },
        { localFolderPath: next, harnessRepositoryPath: null },
      ),
    ).resolves.toEqual({ orphanedHarnessPath: null, locationChanged: true });
  });

  it('rejects silent adoption of an embedded Harness from another project', async () => {
    const previous = await workspace();
    const next = await workspace();
    await writeHarness(next, 'another-project');

    await expect(
      inspectProjectHarnessWorkspaceTransition(
        { id: 'project-1', localFolderPath: previous, harnessRepositoryPath: null },
        { localFolderPath: next, harnessRepositoryPath: null },
      ),
    ).rejects.toThrow('originado por outro projeto');
  });

  it('keeps a dedicated Harness fixed when only the local workspace changes', async () => {
    const previous = await workspace();
    const next = await workspace();
    const dedicated = await workspace();
    await writeFile(join(dedicated, 'manifest.yaml'), 'configured');

    await expect(
      inspectProjectHarnessWorkspaceTransition(
        { id: 'project-1', localFolderPath: previous, harnessRepositoryPath: dedicated },
        { localFolderPath: next, harnessRepositoryPath: dedicated },
      ),
    ).resolves.toEqual({ orphanedHarnessPath: null, locationChanged: false });
  });

  it('returns the orphan warning from the real project update flow', async () => {
    const previous = await gitWorkspace();
    const next = await gitWorkspace();
    const previousHarness = await writeHarness(previous, 'project-1');
    let project = { id: 'project-1', name: 'Project', localFolderPath: previous, harnessRepositoryPath: null } as ProjectEntity;
    const repository = {
      findById: async () => project,
      findAll: async () => [project],
      update: async (_id: string, fields: Partial<ProjectEntity>) => {
        project = { ...project, ...fields };
      },
    };
    const logger = { debug() {}, warn() {}, error() {} };
    const useCase = new UpdateProjectUseCase(logger as never, repository as never, new ProjectWorkspacePolicyService());

    const updated = await useCase.execute({ id: project.id, localFolderPath: next });

    expect(updated.localFolderPath).toBe(await realpath(next));
    expect(updated.orphanedHarnessPath).toBe(await realpath(previousHarness));
    expect(updated.harnessAdoptionStatus).toBe('not_checked');
    expect(updated.harnessSharingEnabled).toBe(false);
  });
});
