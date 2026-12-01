import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

async function temporaryRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'lilka-portable-root-'));
  roots.push(root);
  return root;
}

describe('PortableRootResolver', () => {
  it('resolves workspace .agents and ignores legacy .lilka in v0', async () => {
    const workspace = await temporaryRoot();
    await mkdir(join(workspace, '.lilka'));
    const result = await new PortableRootResolver().resolveForProject({ localFolderPath: workspace });
    expect(result.mode).toBe('workspace');
    const canonicalWorkspace = await realpath(workspace);
    expect(result.root).toBe(join(canonicalWorkspace, '.agents'));
    expect(result.ownershipBoundary).toBe(result.root);
    expect(result.legacyRoot).toBeNull();
    expect(result.migrationState).toBe('not-required');
  });

  it('uses an external dedicated control folder root', async () => {
    const workspace = await temporaryRoot();
    const dedicated = await temporaryRoot();
    const result = await new PortableRootResolver().resolveForProject({ localFolderPath: workspace, harnessRepositoryPath: dedicated });
    expect(result.mode).toBe('dedicated');
    expect(result.root).toBe(await realpath(dedicated));
    expect(result.repositoryRoot).toBe(await realpath(dedicated));
    expect(result.migrationState).toBe('not-required');
  });

  it('supports a control folder nested inside the project workspace (Option A, absolute or relative)', async () => {
    const workspace = await temporaryRoot();
    const control = join(workspace, 'agents-control');
    await mkdir(control);
    const canonicalControl = await realpath(control);
    const canonicalWorkspace = await realpath(workspace);

    const byAbs = await new PortableRootResolver().resolveForProject({ localFolderPath: workspace, harnessRepositoryPath: control });
    expect(byAbs.mode).toBe('dedicated');
    expect(byAbs.root).toBe(canonicalControl);
    expect(byAbs.projectRoot).toBe(canonicalWorkspace);

    const byRel = await new PortableRootResolver().resolveForProject({ localFolderPath: workspace, harnessRepositoryPath: 'agents-control' });
    expect(byRel.mode).toBe('dedicated');
    expect(byRel.root).toBe(canonicalControl);
    expect(byRel.projectRoot).toBe(canonicalWorkspace);
  });

  it('rejects a control folder equal to the project workspace root itself', async () => {
    const workspace = await temporaryRoot();
    await expect(new PortableRootResolver().resolveForProject({ localFolderPath: workspace, harnessRepositoryPath: workspace })).rejects.toThrow(
      'project workspace root',
    );
  });

  it('rejects a symlinked portable root', async () => {
    const workspace = await temporaryRoot();
    const target = await temporaryRoot();
    await symlink(target, join(workspace, '.agents'));
    await expect(new PortableRootResolver().resolveForProject({ localFolderPath: workspace })).rejects.toThrow('symbolic link');
  });
});
