import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessRepositoryPolicyService } from '@/server/lilka/projects/domain/services/harness-repository-policy.service';

describe('HarnessRepositoryPolicyService', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'lilka-harness-policy-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const makeRepo = (overrides: { findByHarnessRepositoryPath?: (path: string) => Promise<unknown>; findById?: (id: string) => Promise<unknown> }) =>
    ({
      findByHarnessRepositoryPath: mock(overrides.findByHarnessRepositoryPath ?? (async () => null)),
      findById: mock(overrides.findById ?? (async () => null)),
    }) as never;

  it('returns null for an empty path (reverts to embedded .lilka)', async () => {
    const service = new HarnessRepositoryPolicyService(makeRepo({}));
    expect(await service.validateAndNormalize('p1', null)).toBeNull();
    expect(await service.validateAndNormalize('p1', '   ')).toBeNull();
  });

  it('normalizes an existing path via realpath', async () => {
    const repoPath = join(dir, 'harness-repo');
    await mkdir(repoPath, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({}));
    const normalized = await service.validateAndNormalize('p1', repoPath);
    expect(normalized).toBeTruthy();
    expect(normalized?.endsWith('harness-repo')).toBe(true);
  });

  it('rejects a path that does not exist', async () => {
    const service = new HarnessRepositoryPolicyService(makeRepo({}));
    await expect(service.validateAndNormalize('p1', join(dir, 'missing'))).rejects.toThrow('não existe');
  });

  it('rejects a repository already linked to another project', async () => {
    const repoPath = join(dir, 'shared-repo');
    await mkdir(repoPath, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({ findByHarnessRepositoryPath: async () => ({ id: 'other-project' }) }));
    await expect(service.validateAndNormalize('p1', repoPath)).rejects.toThrow('já está vinculado a outro projeto');
  });

  it('allows re-linking the same repository to its owning project', async () => {
    const repoPath = join(dir, 'own-repo');
    await mkdir(repoPath, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({ findByHarnessRepositoryPath: async () => ({ id: 'p1' }) }));
    const normalized = await service.validateAndNormalize('p1', repoPath);
    expect(normalized?.endsWith('own-repo')).toBe(true);
  });

  it('rejects a dedicated repository when the project already has an embedded .lilka harness', async () => {
    const workspace = join(dir, 'workspace');
    const embedded = join(workspace, '.lilka');
    await mkdir(embedded, { recursive: true });
    await writeFile(join(embedded, 'manifest.yaml'), 'schemaVersion: 2\n', 'utf8');
    const repoPath = join(dir, 'dedicated-repo');
    await mkdir(repoPath, { recursive: true });

    const service = new HarnessRepositoryPolicyService(makeRepo({ findById: async () => ({ id: 'p1', localFolderPath: workspace }) }));
    await expect(service.validateAndNormalize('p1', repoPath)).rejects.toThrow('já possui um harness embutido');
  });

  it('rejects the home directory as a dedicated harness root', async () => {
    const service = new HarnessRepositoryPolicyService(makeRepo({}));
    await expect(service.validateAndNormalize('p1', homedir())).rejects.toThrow('pasta pessoal');
  });

  it('rejects a dedicated repository located inside the project workspace', async () => {
    const workspace = join(dir, 'ws');
    const inside = join(workspace, 'nested-harness');
    await mkdir(inside, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({ findById: async () => ({ id: 'p1', localFolderPath: workspace }) }));
    await expect(service.validateAndNormalize('p1', inside)).rejects.toThrow('fora da pasta do projeto');
  });

  it('rejects a dedicated repository equal to the project workspace', async () => {
    const workspace = join(dir, 'ws2');
    await mkdir(workspace, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({ findById: async () => ({ id: 'p1', localFolderPath: workspace }) }));
    await expect(service.validateAndNormalize('p1', workspace)).rejects.toThrow('fora da pasta do projeto');
  });
});
