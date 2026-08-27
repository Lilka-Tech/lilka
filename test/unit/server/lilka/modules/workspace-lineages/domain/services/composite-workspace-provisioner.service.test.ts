import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import {
  COMPOSITE_WORKSPACE_MANIFEST,
  CompositeWorkspaceProvisionerService,
} from '@/server/lilka/workspace-lineages/domain/services/composite-workspace-provisioner.service';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { WorkspaceSessionGitQueueService } from '@/server/lilka/workspace-lineages/domain/services/workspace-session-git-queue.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe.serial('CompositeWorkspaceProvisionerService', () => {
  let projectRoot: string;
  let lilkaHome: string;
  let priorLilkaHome: string | undefined;
  let bash: BashAdapter;
  let git: WorkspaceGitService;
  let provisioner: CompositeWorkspaceProvisionerService;

  beforeEach(async () => {
    projectRoot = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-composite-project-')));
    lilkaHome = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-composite-home-')));
    priorLilkaHome = process.env.LILKA_HOME;
    process.env.LILKA_HOME = lilkaHome;
    const logger = createPinoLoggerMock() as never;
    bash = new BashAdapter(logger);
    git = new WorkspaceGitService(bash, logger);
    provisioner = new CompositeWorkspaceProvisionerService(git, new WorkspaceSessionGitQueueService(logger), logger);
    // Other Bun test files share process.env. Pin the instance to this test's
    // isolated home so parallel files cannot redirect its managed paths.
    (provisioner as unknown as { workspacesRoot: string }).workspacesRoot = join(lilkaHome, 'workspaces');
  });

  afterEach(async () => {
    if (priorLilkaHome === undefined) delete process.env.LILKA_HOME;
    else process.env.LILKA_HOME = priorLilkaHome;
    await rm(projectRoot, { recursive: true, force: true });
    await rm(lilkaHome, { recursive: true, force: true });
  });

  async function initializeRepository(relativePath: string): Promise<string> {
    const repositoryPath = join(projectRoot, relativePath);
    await mkdir(repositoryPath, { recursive: true });
    await bash.runBashWithArgs('git', ['init', '-b', 'main'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['config', 'user.email', 'lilka-test@example.com'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['config', 'user.name', 'Lilka Test'], undefined, undefined, repositoryPath);
    await writeFile(join(repositoryPath, 'tracked.txt'), `${relativePath}\n`);
    await bash.runBashWithArgs('git', ['add', '.'], undefined, undefined, repositoryPath);
    await bash.runBashWithArgs('git', ['commit', '-m', 'initial'], undefined, undefined, repositoryPath);
    return repositoryPath;
  }

  it('creates one checkpointed worktree per repository and reuses unchanged membership', async () => {
    const api = await initializeRepository('api');
    const web = await initializeRepository('packages/web');
    await writeFile(join(api, 'tracked.txt'), 'preexisting local edit\n');

    const first = await provisioner.provision({ bundleId: 'bundle-123', projectRoot, repositories: [{ repositoryPath: web }, { repositoryPath: api }] });

    expect(first.reused).toBe(false);
    expect(first.root).toBe(join(lilkaHome, 'workspaces', 'bundle-123'));
    expect(first.manifest.repositories.map((member) => member.repositoryRelativePath)).toEqual(['api', 'packages/web']);
    expect(await readFile(join(first.root, 'api', 'tracked.txt'), 'utf8')).toBe('preexisting local edit\n');
    expect(await readFile(join(first.root, 'packages/web', 'tracked.txt'), 'utf8')).toBe('packages/web\n');
    expect(JSON.parse(await readFile(join(first.root, COMPOSITE_WORKSPACE_MANIFEST), 'utf8')).version).toBe(1);

    const second = await provisioner.provision({ bundleId: 'bundle-123', projectRoot, repositories: [{ repositoryPath: api }, { repositoryPath: web }] });
    expect(second.reused).toBe(true);
    expect(second.manifest.repositories).toEqual(first.manifest.repositories);
  });

  it('adds a repository discovered after the bundle was created without replacing its active workspace', async () => {
    const api = await initializeRepository('api');
    const first = await provisioner.provision({ bundleId: 'bundle-live', projectRoot, repositories: [{ repositoryPath: api }] });
    const originalMember = first.manifest.repositories[0];

    const web = await initializeRepository('web');
    const reconciled = await provisioner.provision({
      bundleId: 'bundle-live',
      projectRoot,
      repositories: [{ repositoryPath: api }, { repositoryPath: web }],
    });

    expect(reconciled.root).toBe(first.root);
    expect(reconciled.reused).toBe(false);
    expect(reconciled.manifest.repositories.map((member) => member.repositoryRelativePath)).toEqual(['api', 'web']);
    expect(reconciled.manifest.repositories.find((member) => member.repositoryRelativePath === 'api')).toEqual(originalMember);
    expect(await readFile(join(first.root, 'web', 'tracked.txt'), 'utf8')).toBe('web\n');

    const reused = await provisioner.provision({ bundleId: 'bundle-live', projectRoot, repositories: [{ repositoryPath: api }, { repositoryPath: web }] });
    expect(reused.reused).toBe(true);
    expect(reused.manifest.repositories).toEqual(reconciled.manifest.repositories);
  });

  it('moves only the selected repository member to another original-root head', async () => {
    const api = await initializeRepository('api');
    const web = await initializeRepository('web');
    const first = await provisioner.provision({ bundleId: 'bundle-switch', projectRoot, repositories: [{ repositoryPath: api }, { repositoryPath: web }] });
    const originalWeb = first.manifest.repositories.find((member) => member.repositoryPath === web);
    await bash.runBashWithArgs('git', ['switch', '-c', 'feature/api'], undefined, undefined, api);
    await writeFile(join(api, 'feature.txt'), 'feature root\n');
    await bash.runBashWithArgs('git', ['add', '.'], undefined, undefined, api);
    await bash.runBashWithArgs('git', ['commit', '-m', 'feature root'], undefined, undefined, api);
    const featureSha = (await bash.runBashWithArgs('git', ['rev-parse', 'HEAD'], undefined, undefined, api)).trim();

    const replacement = await provisioner.replaceMemberBase({
      bundleId: 'bundle-switch',
      repositoryPath: api,
      baseSha: featureSha,
      previousDestinationBranch: 'main',
    });

    expect(await readFile(join(replacement.worktreePath, 'feature.txt'), 'utf8')).toBe('feature root\n');
    const persisted = JSON.parse(await readFile(join(first.root, COMPOSITE_WORKSPACE_MANIFEST), 'utf8'));
    expect(persisted.repositories.find((member: { repositoryPath: string }) => member.repositoryPath === api).baseSha).toBe(featureSha);
    expect(persisted.repositories.find((member: { repositoryPath: string }) => member.repositoryPath === web)).toEqual(originalWeb);
  });

  it('preserves existing members and manifest when adding a later repository fails', async () => {
    const api = await initializeRepository('api');
    const first = await provisioner.provision({ bundleId: 'bundle-live-rollback', projectRoot, repositories: [{ repositoryPath: api }] });
    const web = await initializeRepository('web');
    const createManagedWorktree = git.createManagedWorktree.bind(git);
    git.createManagedWorktree = async (repositoryPath, ...args) => {
      if (repositoryPath === web) throw new Error('synthetic live-addition failure');
      return createManagedWorktree(repositoryPath, ...args);
    };

    await expect(
      provisioner.provision({
        bundleId: 'bundle-live-rollback',
        projectRoot,
        repositories: [{ repositoryPath: api }, { repositoryPath: web }],
      }),
    ).rejects.toThrow();

    const persisted = JSON.parse(await readFile(join(first.root, COMPOSITE_WORKSPACE_MANIFEST), 'utf8'));
    expect(persisted.repositories.map((member: { repositoryRelativePath: string }) => member.repositoryRelativePath)).toEqual(['api']);
    expect(await readFile(join(first.root, 'api', 'tracked.txt'), 'utf8')).toBe('api\n');
    await expect(stat(join(first.root, 'web'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rolls back clean worktrees created before a later repository fails', async () => {
    const api = await initializeRepository('api');
    const web = await initializeRepository('web');
    const createManagedWorktree = git.createManagedWorktree.bind(git);
    let attempts = 0;
    git.createManagedWorktree = async (...args) => {
      attempts += 1;
      if (attempts === 2) throw new Error('synthetic second-repository failure');
      return createManagedWorktree(...args);
    };

    await expect(
      provisioner.provision({ bundleId: 'bundle-rollback', projectRoot, repositories: [{ repositoryPath: api }, { repositoryPath: web }] }),
    ).rejects.toThrow('synthetic second-repository failure');

    await expect(stat(join(lilkaHome, 'workspaces', 'bundle-rollback'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await bash.runBashWithArgs('git', ['worktree', 'list', '--porcelain'], undefined, undefined, api)).not.toContain('bundle-rollback/api');
  });

  it('rejects nested membership and paths outside the project boundary', async () => {
    const parent = await initializeRepository('parent');
    const child = await initializeRepository('parent/child');

    await expect(
      provisioner.provision({ bundleId: 'bundle-nested', projectRoot, repositories: [{ repositoryPath: parent }, { repositoryPath: child }] }),
    ).rejects.toThrow('Nested Git repositories');

    const outside = realpathSync(await mkdtemp(join(tmpdir(), 'lilka-composite-outside-')));
    try {
      await mkdir(outside, { recursive: true });
      await bash.runBashWithArgs('git', ['init'], undefined, undefined, outside);
      await expect(provisioner.provision({ bundleId: 'bundle-outside', projectRoot, repositories: [{ repositoryPath: outside }] })).rejects.toThrow(
        'Unsafe repository relative path',
      );
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});
