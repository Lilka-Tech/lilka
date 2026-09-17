import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { workspaceBundleManifestPath, writeWorkspaceBundleManifest } from '@/server/shared/helpers/workspace-bundle.helper';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';

const cleanup: string[] = [];

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe('WorkspaceCommandSafetyService', () => {
  test.skipIf(process.platform !== 'darwin')('allows writes only in the workspace and declared bundle members', async () => {
    const bundle = await mkdtemp(join(tmpdir(), 'lilka-command-bundle-'));
    const member = await mkdtemp(join(tmpdir(), 'lilka-command-member-'));
    cleanup.push(bundle, member, workspaceBundleManifestPath(bundle));
    await symlink(member, join(bundle, 'repository'), 'dir');
    await writeWorkspaceBundleManifest(bundle, [await realpath(member)]);

    const sandbox = new WorkspaceCommandSafetyService().sandboxProcess(bundle);
    const profile = sandbox.args.at(-1) ?? '';
    expect(profile).toContain(await realpath(bundle));
    expect(profile).toContain(await realpath(member));

    const child = Bun.spawn([sandbox.shell, ...sandbox.args, '/bin/sh', '-c', 'printf ok > repository/proof.txt'], {
      cwd: bundle,
      env: { ...process.env, ...sandbox.env },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const stderr = await new Response(child.stderr).text();
    expect(await child.exited, stderr).toBe(0);
    expect(await Bun.file(join(member, 'proof.txt')).text()).toBe('ok');
  });

  test.skipIf(process.platform !== 'darwin')('blocks reads from sibling user paths', async () => {
    const workspace = await mkdtemp(join(homedir(), '.lilka-command-root-'));
    const sibling = await mkdtemp(join(homedir(), '.lilka-command-sibling-'));
    cleanup.push(workspace, sibling);
    await writeFile(join(sibling, 'secret.txt'), 'secret');
    const sandbox = new WorkspaceCommandSafetyService().sandboxProcess(workspace);
    const child = Bun.spawn([sandbox.shell, ...sandbox.args, '/bin/sh', '-c', `cat '${join(sibling, 'secret.txt')}'`], {
      cwd: workspace,
      env: { ...process.env, ...sandbox.env },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(await child.exited).not.toBe(0);
  });
});

test.skipIf(process.platform === 'darwin')('blocks mutable execution when OS enforcement is unavailable', () => {
  expect(() => new WorkspaceCommandSafetyService().sandboxProcess('/tmp')).toThrow('Mutable shell execution is blocked');
});
