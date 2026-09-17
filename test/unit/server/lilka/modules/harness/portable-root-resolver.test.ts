import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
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
  it('resolves workspace .agents and reports a legacy migration', async () => {
    const workspace = await temporaryRoot();
    await mkdir(join(workspace, '.lilka'));
    const result = await new PortableRootResolver().resolveForProject({ localFolderPath: workspace });
    expect(result.mode).toBe('workspace');
    const canonicalWorkspace = await realpath(workspace);
    expect(result.root).toBe(join(canonicalWorkspace, '.agents'));
    expect(result.ownershipBoundary).toBe(result.root);
    expect(result.legacyRoot).toBe(join(canonicalWorkspace, '.lilka'));
    expect(result.migrationState).toBe('required');
  });

  it('uses a dedicated repository root and never nests it in the workspace', async () => {
    const workspace = await temporaryRoot();
    const dedicated = await temporaryRoot();
    await writeFile(join(dedicated, 'lilka.json'), '{}');
    const result = await new PortableRootResolver().resolveForProject({ localFolderPath: workspace, harnessRepositoryPath: dedicated });
    expect(result.mode).toBe('dedicated');
    expect(result.root).toBe(await realpath(dedicated));
    expect(result.repositoryRoot).toBe(await realpath(dedicated));
    expect(result.migrationState).toBe('migrated');
  });

  it('rejects dedicated repositories nested inside the workspace', async () => {
    const workspace = await temporaryRoot();
    const dedicated = join(workspace, 'harness');
    await mkdir(dedicated);
    await expect(new PortableRootResolver().resolveForProject({ localFolderPath: workspace, harnessRepositoryPath: dedicated })).rejects.toThrow('outside');
  });

  it('rejects a symlinked portable root', async () => {
    const workspace = await temporaryRoot();
    const target = await temporaryRoot();
    await symlink(target, join(workspace, '.agents'));
    await expect(new PortableRootResolver().resolveForProject({ localFolderPath: workspace })).rejects.toThrow('symbolic link');
  });

  it('surfaces an interrupted manifest as resumable migration state', async () => {
    const workspace = await temporaryRoot();
    await mkdir(join(workspace, '.lilka'));
    await mkdir(join(workspace, '.agents'));
    await writeFile(join(workspace, '.agents', 'lilka.json'), JSON.stringify({ migration: { incomplete: true } }));
    const result = await new PortableRootResolver().resolveForProject({ localFolderPath: workspace });
    expect(result.migrationState).toBe('incomplete');
  });
});
