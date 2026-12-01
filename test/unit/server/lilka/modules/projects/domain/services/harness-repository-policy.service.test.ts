import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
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

  it('returns null for an empty path (reverts to embedded .agents)', async () => {
    const service = new HarnessRepositoryPolicyService(makeRepo({}));
    expect(await service.validateAndNormalize('p1', null)).toBeNull();
    expect(await service.validateAndNormalize('p1', '   ')).toBeNull();
  });

  it('normalizes an existing external path via realpath', async () => {
    const repoPath = join(dir, 'harness-repo');
    await mkdir(repoPath, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({}));
    const normalized = await service.validateAndNormalize('p1', repoPath);
    expect(normalized).toBe(await realpath(repoPath));
  });

  it('allows selecting a subfolder inside the project workspace as the agent control folder (Option A)', async () => {
    const workspace = join(dir, 'ws');
    const inside = join(workspace, 'agents-control');
    await mkdir(inside, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({ findById: async () => ({ id: 'p1', localFolderPath: workspace }) }));
    expect(await service.validateAndNormalize('p1', inside)).toBe(await realpath(inside));
    expect(await service.validateAndNormalize('p1', 'agents-control')).toBe(await realpath(inside));
  });

  it('normalizes pointing directly to <project>/.agents back to null (default layout)', async () => {
    const workspace = join(dir, 'ws-default');
    const dotAgents = join(workspace, '.agents');
    await mkdir(dotAgents, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({ findById: async () => ({ id: 'p1', localFolderPath: workspace }) }));
    expect(await service.validateAndNormalize('p1', dotAgents)).toBeNull();
  });

  it('rejects a path that does not exist', async () => {
    const service = new HarnessRepositoryPolicyService(makeRepo({}));
    await expect(service.validateAndNormalize('p1', join(dir, 'missing'))).rejects.toThrow('não existe');
  });

  it('rejects a control folder already linked to another project', async () => {
    const repoPath = join(dir, 'shared-repo');
    await mkdir(repoPath, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({ findByHarnessRepositoryPath: async () => ({ id: 'other-project' }) }));
    await expect(service.validateAndNormalize('p1', repoPath)).rejects.toThrow('já está vinculad');
  });

  it('allows re-linking the same control folder to its owning project', async () => {
    const repoPath = join(dir, 'own-repo');
    await mkdir(repoPath, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({ findByHarnessRepositoryPath: async () => ({ id: 'p1' }) }));
    const normalized = await service.validateAndNormalize('p1', repoPath);
    expect(normalized?.endsWith('own-repo')).toBe(true);
  });

  it('rejects the home directory as an agent control folder', async () => {
    const service = new HarnessRepositoryPolicyService(makeRepo({}));
    await expect(service.validateAndNormalize('p1', homedir())).rejects.toThrow('pasta pessoal');
  });

  it('rejects a control folder equal to the project workspace root itself', async () => {
    const workspace = join(dir, 'ws2');
    await mkdir(workspace, { recursive: true });
    const service = new HarnessRepositoryPolicyService(makeRepo({ findById: async () => ({ id: 'p1', localFolderPath: workspace }) }));
    await expect(service.validateAndNormalize('p1', workspace)).rejects.toThrow('própria raiz do projeto');
  });
});
