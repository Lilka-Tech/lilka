import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DiffParserService } from '@/server/lilka/projects/worktrees/domain/services/diff-parser.service';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';

const roots: string[] = [];
const projectId = '11111111-1111-4111-8111-111111111111';

async function git(cwd: string, ...args: string[]) {
  const process = Bun.spawn(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(process.stdout).text(), new Response(process.stderr).text(), process.exited]);
  if (exitCode !== 0) throw new Error(stderr || stdout);
  return stdout.trim();
}

afterEach(async () => {
  delete process.env.LILKA_WORKTREE_ROOT;
  delete process.env.LILKA_WORKSPACE_BUNDLE_ROOT;
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('WorktreeService', () => {
  it.each([
    false,
    true,
  ])('opens a workspace with missing legacy TIG members (root missing: %s) while preserving surviving dirty worktrees', async (removeRoot) => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-missing-tig-'));
    roots.push(root);
    process.env.LILKA_WORKSPACE_BUNDLE_ROOT = join(root, '.bundles');
    const api = join(root, 'api');
    const web = join(root, 'web');
    for (const repo of [api, web]) {
      await mkdir(repo);
      await git(repo, 'init', '-b', 'main');
      await git(repo, 'config', 'user.email', 'test@lilka.local');
      await git(repo, 'config', 'user.name', 'Lilka Test');
      await writeFile(join(repo, 'file.txt'), 'original\n');
      await git(repo, 'add', '.');
      await git(repo, 'commit', '-m', 'initial');
    }
    const missingTig = join(root, '.lilka', 'tig', 'roots', 'old', 'members', 'gone');
    await git(api, 'worktree', 'add', '--detach', missingTig);
    await rm(removeRoot ? join(root, '.lilka', 'tig') : missingTig, { recursive: true });
    const oldBundle = join(process.env.LILKA_WORKSPACE_BUNDLE_ROOT, `task-project-${projectId}`);
    await mkdir(oldBundle, { recursive: true });
    await symlink(missingTig, join(oldBundle, 'api'), 'dir');
    const surviving = join(root, '.worktrees', 'web-feature');
    await git(web, 'worktree', 'add', '-b', 'feature', surviving);
    await writeFile(join(surviving, 'file.txt'), 'surviving dirty\n');
    const stored = {
      version: 1,
      members: [
        { repositoryPath: api, repositoryRelativePath: 'api', worktreePath: missingTig, branch: 'old-sha', detached: true, managed: false },
        { repositoryPath: web, repositoryRelativePath: 'web', worktreePath: surviving, branch: 'feature', detached: false, managed: false },
        {
          repositoryPath: join(root, 'deleted-repo'),
          repositoryRelativePath: 'deleted-repo',
          worktreePath: join(root, 'deleted-repo'),
          branch: 'main',
          detached: false,
          managed: false,
        },
      ],
    };
    const projects = { findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: stored }) } as never;
    const owners = { find: async () => [], findOneBy: async () => null } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const listed = await service.listProjectWorktrees(projectId);
    expect(listed.repositories).toHaveLength(2);
    expect(listed.repositories[0].worktrees.some((member) => member.worktreePath === missingTig)).toBe(false);
    const selection = await service.currentSelection(projectId);
    expect(selection.members.find((member) => member.repositoryRelativePath === 'api')?.worktreePath).toBe(await realpath(api));
    expect(selection.members.find((member) => member.repositoryRelativePath === 'web')?.worktreePath).toBe(await realpath(surviving));
    expect(
      (await service.queryChanges(projectId, selection)).changes.some((entry) =>
        entry.hunks.some((hunk) => hunk.lines.some((line) => line.content === 'surviving dirty')),
      ),
    ).toBe(true);
    expect(stored.members[0].worktreePath).toBe(missingTig);
    expect(await Bun.file(join(surviving, 'file.txt')).text()).toBe('surviving dirty\n');
    expect(await git(api, 'worktree', 'list', '--porcelain')).toContain(missingTig);
    expect(await realpath(join(oldBundle, 'api'))).toBe(await realpath(api));
  });

  it('retains folder identity and dirty changes for a single child repository', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-single-child-repo-'));
    roots.push(root);
    await git(root, 'init', '-b', 'main');
    const repo = join(root, 'api');
    await mkdir(repo);
    await git(repo, 'init', '-b', 'main');
    await git(repo, 'config', 'user.email', 'test@lilka.local');
    await git(repo, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(repo, 'file.txt'), 'original\n');
    await git(repo, 'add', '.');
    await git(repo, 'commit', '-m', 'initial');
    await writeFile(join(repo, 'file.txt'), 'dirty\n');
    const projects = {
      findOneBy: async () => ({
        id: projectId,
        localFolderPath: root,
        workspaceSelection: {
          version: 1,
          members: [{ repositoryPath: root, repositoryRelativePath: '.', worktreePath: root, branch: 'main', detached: false, managed: false }],
        },
      }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const selection = await service.defaultSelection(projectId);
    expect(selection.members).toHaveLength(1);
    expect(selection.members[0].repositoryRelativePath).toBe('api');
    const listed = await service.listProjectWorktrees(projectId);
    expect(listed.repositories[0].repositoryRelativePath).toBe('api');
    expect(listed.selection.members[0].repositoryRelativePath).toBe('api');
    expect((await service.currentSelection(projectId)).members[0].repositoryRelativePath).toBe('api');
    const changes = await service.queryChanges(projectId, selection, selection.members[0].repositoryPath);
    expect(changes.changes).toHaveLength(1);
    expect(changes.changes[0].repositoryRelativePath).toBe('api');
    expect(changes.changes[0].path).toBe('file.txt');
  });

  it('compares both branch snapshots without including dirty files or switching checkout', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-branch-diff-'));
    roots.push(root);
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'shared.txt'), 'original\n');
    await writeFile(join(root, 'rename-before.txt'), 'rename content\n');
    await writeFile(join(root, 'deleted.txt'), 'deleted content\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    await git(root, 'checkout', '-b', 'feature');
    await git(root, 'mv', 'rename-before.txt', 'rename-after.txt');
    await git(root, 'rm', 'deleted.txt');
    await writeFile(join(root, 'feature.txt'), 'feature content\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'feature');
    await git(root, 'checkout', 'main');
    await writeFile(join(root, 'base-only.txt'), 'base advanced\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'base advanced');
    await writeFile(join(root, 'shared.txt'), 'staged dirty\n');
    await git(root, 'add', 'shared.txt');
    await writeFile(join(root, 'shared.txt'), 'dirty\n');
    await writeFile(join(root, 'untracked.txt'), 'untracked\n');
    const projects = { findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }) } as never;
    const owners = { find: async () => [], findOneBy: async () => null } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const selection = await service.defaultSelection(projectId);
    const comparison = await service.queryChanges(projectId, selection, undefined, { baseBranch: 'main', headBranch: 'feature' });
    expect(comparison.changes.map((entry) => entry.path).sort()).toEqual(['base-only.txt', 'deleted.txt', 'feature.txt', 'rename-after.txt']);
    expect(comparison.changes.find((entry) => entry.path === 'deleted.txt')?.status).toBe('deleted');
    expect(comparison.changes.find((entry) => entry.path === 'rename-after.txt')).toMatchObject({ status: 'renamed', oldPath: 'rename-before.txt' });
    expect(
      comparison.changes.find((entry) => entry.path === 'feature.txt')!.hunks[0].lines.some((line) => line.content === 'feature content' && line.type === '+'),
    ).toBe(true);
    expect(
      comparison.changes.find((entry) => entry.path === 'base-only.txt')!.hunks[0].lines.some((line) => line.content === 'base advanced' && line.type === '-'),
    ).toBe(true);
    const reverse = await service.queryChanges(projectId, selection, undefined, { baseBranch: 'feature', headBranch: 'main' });
    expect(
      reverse.changes.find((entry) => entry.path === 'base-only.txt')!.hunks[0].lines.some((line) => line.content === 'base advanced' && line.type === '+'),
    ).toBe(true);
    expect((await service.queryChanges(projectId, selection)).changes.map((entry) => entry.path).sort()).toEqual(['shared.txt', 'untracked.txt']);
    expect((await service.queryChanges(projectId, selection, undefined, { baseBranch: 'main', headBranch: 'main' })).changes).toEqual([]);
    await expect(service.queryChanges(projectId, selection, undefined, { baseBranch: '--output=unsafe', headBranch: 'feature' })).rejects.toThrow();
    await expect(service.queryChanges(projectId, selection, undefined, { baseBranch: 'missing', headBranch: 'feature' })).rejects.toThrow();
    await expect(service.queryChanges(projectId, selection, undefined, { baseBranch: 'main..feature', headBranch: 'feature' })).rejects.toThrow();
    expect((await service.queryChanges(projectId, selection, undefined, { baseBranch: 'HEAD', headBranch: 'main' })).changes).toEqual([]);
    const featureCheckout = join(root, 'feature-checkout');
    await git(root, 'worktree', 'add', featureCheckout, 'feature');
    const featureSelection = {
      ...selection,
      members: selection.members.map((member) => ({ ...member, worktreePath: featureCheckout, branch: 'feature' })),
    };
    const worktreeComparison = await service.queryChanges(projectId, featureSelection, undefined, { baseBranch: 'main', headBranch: 'HEAD' });
    expect(worktreeComparison.changes.map((entry) => entry.path).sort()).toEqual(comparison.changes.map((entry) => entry.path).sort());
    await git(root, 'worktree', 'remove', featureCheckout);
    expect(await git(root, 'branch', '--show-current')).toBe('main');
    expect(await Bun.file(join(root, 'shared.txt')).text()).toBe('dirty\n');
  });

  it('loads every diff in a large dirty workspace across staged, unstaged and branch comparisons', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-many-diffs-'));
    roots.push(root);
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    const paths = Array.from({ length: 48 }, (_, index) => `file-${index}.txt`);
    await Promise.all(paths.map((path) => writeFile(join(root, path), 'original\n')));
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    await git(root, 'checkout', '-b', 'feature');
    await Promise.all(paths.map((path) => writeFile(join(root, path), 'changed\n')));
    await git(root, 'add', ...paths.slice(0, 24));
    const projects = { findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }) } as never;
    const owners = { find: async () => [], findOneBy: async () => null } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const selection = await service.defaultSelection(projectId);
    const dirty = await service.queryChanges(projectId, selection);
    expect(dirty.changes.map((entry) => entry.path).sort()).toEqual([...paths].sort());
    expect(dirty.changes.filter((entry) => entry.changeArea === 'staged')).toHaveLength(24);
    expect(dirty.changes.filter((entry) => entry.changeArea === 'unstaged')).toHaveLength(24);
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'feature');
    const branches = await service.queryChanges(projectId, selection, undefined, { baseBranch: 'main', headBranch: 'feature' });
    expect(branches.changes.map((entry) => entry.path).sort()).toEqual([...paths].sort());
  });

  it('opens a reviewed imported lineage using only local Git objects and preserves the other repository', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-imported-workspace-'));
    roots.push(root);
    const repo = join(root, 'app');
    const other = join(root, 'api');
    for (const folder of [repo, other]) {
      await mkdir(folder);
      await git(folder, 'init', '-b', 'main');
      await git(folder, 'config', 'user.name', 'Lilka Test');
      await git(folder, 'config', 'user.email', 'test@lilka.local');
      await writeFile(join(folder, 'README.md'), 'owned fixture');
      await git(folder, 'add', '.');
      await git(folder, 'commit', '-m', 'fixture');
    }
    process.env.LILKA_WORKTREE_ROOT = join(root, 'managed');
    const head = await git(repo, 'rev-parse', 'HEAD');
    const project: any = { id: projectId, localFolderPath: root, workspaceSelection: null };
    const projects: any = {
      findOneBy: async () => project,
      update: async (_: string, data: any) => {
        Object.assign(project, data);
        return { affected: 1 };
      },
    };
    const owners: any = { find: async () => [], findOneBy: async () => null };
    const data: any = {
      bundles: [{ ref: 'workspace-bundle:owned', schemaVersion: 1, trust: 'trusted', reviewStatus: 'approved' }],
      lineages: [
        {
          ref: 'workspace-lineage:owned',
          bundleRef: 'workspace-bundle:owned',
          repositoryRelativePath: 'app',
          destinationBranch: 'continuation',
          baseSha: head,
          continuationHeadSha: head,
          trust: 'trusted',
          reviewStatus: 'approved',
        },
      ],
      revisionSets: [],
      promotions: [],
    };
    const snapshots: any = {
      snapshot: async (id: string) => (id === projectId ? structuredClone(data) : { bundles: [], lineages: [] }),
      resolveRepositoryPath: async (_: string, path: string) => realpath(join(root, path)),
    };
    const service: any = new WorktreeService(projects, owners, owners, new DiffParserService());
    service.workspaceSnapshots = snapshots;
    data.lineages[0].reviewStatus = 'pending';
    await expect(service.openImportedLineage(projectId, 'workspace-lineage:owned')).rejects.toThrow(/revis/i);
    expect(project.workspaceSelection).toBeNull();
    data.lineages[0].reviewStatus = 'approved';
    data.bundles[0].trust = 'untrusted';
    await expect(service.openImportedLineage(projectId, 'workspace-lineage:owned')).rejects.toThrow(/revis/i);
    expect(project.workspaceSelection).toBeNull();
    data.bundles[0].trust = 'trusted';
    data.lineages[0].repositoryRelativePath = '..';
    await expect(service.openImportedLineage(projectId, 'workspace-lineage:owned')).rejects.toThrow(/pertence/);
    expect(project.workspaceSelection).toBeNull();
    data.lineages[0].repositoryRelativePath = 'app';
    const selected = await service.openImportedLineage(projectId, 'workspace-lineage:owned');
    const member = selected.members.find((item: any) => item.repositoryRelativePath === 'app');
    expect(member.worktreePath).not.toBe(await realpath(repo));
    expect(await git(member.worktreePath, 'rev-parse', 'HEAD')).toBe(head);
    expect(selected.members.find((item: any) => item.repositoryRelativePath === 'api').worktreePath).toBe(await realpath(other));
    const second = await service.openImportedLineage(projectId, 'workspace-lineage:owned');
    expect(second).toEqual(selected);
    expect(await git(repo, 'branch', '--show-current')).toBe('main');
    data.lineages[0].continuationHeadSha = '0'.repeat(40);
    await expect(service.openImportedLineage(projectId, 'workspace-lineage:owned')).rejects.toThrow();
    expect(project.workspaceSelection).toEqual(selected);
    data.lineages[0].continuationHeadSha = head;
    await writeFile(join(member.worktreePath, 'README.md'), 'Local work must be preserved');
    expect(await service.openImportedLineage(projectId, 'workspace-lineage:owned')).toEqual(selected);
    await git(member.worktreePath, 'commit', '-am', 'owned local continuation');
    const advanced = await git(member.worktreePath, 'rev-parse', 'HEAD');
    await expect(service.openImportedLineage(projectId, 'workspace-lineage:owned')).rejects.toThrow(/avançou/);
    expect(await git(member.worktreePath, 'rev-parse', 'HEAD')).toBe(advanced);
    expect(project.workspaceSelection).toEqual(selected);
    await expect(service.openImportedLineage('foreign-project', 'workspace-lineage:owned')).rejects.toThrow();
  });

  it('preserves a selected child worktree when discovery adds another repository', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-persisted-workspace-'));
    process.env.LILKA_WORKSPACE_BUNDLE_ROOT = join(root, '.bundles');
    const repository = join(root, 'api');
    roots.push(root);
    await mkdir(repository, { recursive: true });
    await git(repository, 'init', '-b', 'main');
    await git(repository, 'config', 'user.email', 'test@lilka.local');
    await git(repository, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(repository, 'README.md'), 'base\n');
    await git(repository, 'add', '.');
    await git(repository, 'commit', '-m', 'initial');
    const canonicalRepository = await realpath(repository);
    const customCheckout = join(root, '.worktrees', 'api-feature');
    await git(repository, 'worktree', 'add', '-b', 'feature', customCheckout);
    const web = join(root, 'web');
    await mkdir(web);
    await git(web, 'init', '-b', 'main');
    const projects = {
      findOneBy: async () => ({
        id: projectId,
        localFolderPath: root,
        workspaceSelection: {
          version: 1,
          members: [
            {
              repositoryPath: canonicalRepository,
              repositoryRelativePath: 'api',
              worktreePath: await realpath(customCheckout),
              branch: 'feature',
              detached: false,
              managed: false,
            },
          ],
        },
      }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());

    const listed = await service.listProjectWorktrees(projectId);

    expect(listed.repositories.map((entry) => entry.repositoryPath)).toEqual([canonicalRepository, await realpath(web)]);
    expect(listed.selection?.members.find((member) => member.repositoryPath === canonicalRepository)?.worktreePath).toBe(await realpath(customCheckout));
  });

  it('discovers worktrees and returns staged, unstaged and untracked changes without commit history', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka worktrees '));
    roots.push(root);
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'staged.txt'), 'base\n');
    await writeFile(join(root, 'unstaged.txt'), 'base\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    await git(root, 'branch', 'feature/not-checked-out');
    const secondary = `${root} other`;
    roots.push(secondary);
    await git(root, 'worktree', 'add', '-b', 'feature/worktree-test', secondary, 'main');

    const projects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const listed = await service.listProjectWorktrees(projectId);
    expect(listed.repositories).toHaveLength(1);
    expect(listed.repositories[0].worktrees.map((item) => item.branch)).toContain('feature/worktree-test');
    expect(listed.repositories[0].branches).toEqual(expect.arrayContaining(['main', 'feature/not-checked-out', 'feature/worktree-test']));
    expect(listed.repositories[0].worktrees.find((item) => item.isMain)?.worktreePath).toBe(await git(root, 'rev-parse', '--show-toplevel'));

    const secondaryProjects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: secondary, workspaceSelection: null }),
      update: async () => ({ affected: 1 }),
    } as never;
    const fromSecondary = new WorktreeService(secondaryProjects, owners, owners, new DiffParserService());
    const secondaryListing = await fromSecondary.listProjectWorktrees(projectId);
    expect(secondaryListing.repositories[0].worktrees.find((item) => item.isMain)?.worktreePath).toBe(await git(root, 'rev-parse', '--show-toplevel'));

    await writeFile(join(root, 'staged.txt'), 'staged\n');
    await git(root, 'add', 'staged.txt');
    await writeFile(join(root, 'unstaged.txt'), 'unstaged\n');
    await writeFile(join(root, 'untracked.bin'), new Uint8Array([0, 1, 2]));
    const selection = await service.defaultSelection(projectId);
    const result = await service.queryChanges(projectId, selection);
    expect(result.changes.map((change) => [change.path, change.changeArea])).toEqual(
      expect.arrayContaining([
        ['staged.txt', 'staged'],
        ['unstaged.txt', 'unstaged'],
        ['untracked.bin', 'untracked'],
      ]),
    );

    await git(root, 'mv', 'unstaged.txt', 'renamed.txt');
    await git(root, 'rm', '-f', 'staged.txt');
    const renameAndDelete = await service.queryChanges(projectId, selection);
    expect(renameAndDelete.changes.some((change) => change.status === 'renamed' && change.path === 'renamed.txt')).toBe(true);
    expect(renameAndDelete.changes.some((change) => change.status === 'deleted')).toBe(true);
  });

  it('consolidates a file with both staged and unstaged edits into a single mixed entry', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-consolidate-'));
    roots.push(root);
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    // A file long enough that a staged edit near the top and an unstaged edit near
    // the bottom land in two separate git diff hunks.
    const baseLines = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`);
    await writeFile(join(root, 'both.txt'), `${baseLines.join('\n')}\n`);
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');

    const projects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());

    // Stage an edit near the top, then leave a separate edit near the bottom unstaged.
    const staged = [...baseLines];
    staged[1] = 'line 2 STAGED';
    await writeFile(join(root, 'both.txt'), `${staged.join('\n')}\n`);
    await git(root, 'add', 'both.txt');
    const mixed = [...staged];
    mixed[38] = 'line 39 UNSTAGED';
    await writeFile(join(root, 'both.txt'), `${mixed.join('\n')}\n`);

    const selection = await service.defaultSelection(projectId);
    const result = await service.queryChanges(projectId, selection);

    const bothEntries = result.changes.filter((change) => change.path === 'both.txt');
    expect(bothEntries).toHaveLength(1);
    const [entry] = bothEntries;
    expect(entry.changeArea).toBe('mixed');
    // Both the staged and the unstaged edits are present in the consolidated card.
    const addedLines = entry.hunks.flatMap((hunk) => hunk.lines).filter((line) => line.type === '+');
    expect(addedLines.some((line) => line.content === 'line 2 STAGED')).toBe(true);
    expect(addedLines.some((line) => line.content === 'line 39 UNSTAGED')).toBe(true);
    // Hunks are ordered by position within the file.
    const starts = entry.hunks.map((hunk) => hunk.newStart);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it('discovers detached worktrees and provisions collision-safe managed worktrees', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-detached-'));
    const managed = await mkdtemp(join(tmpdir(), 'lilka-managed-'));
    roots.push(root, managed);
    process.env.LILKA_WORKTREE_ROOT = managed;
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'README.md'), 'base\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    const detached = `${root}-detached`;
    roots.push(detached);
    await git(root, 'worktree', 'add', '--detach', detached, 'HEAD');
    const projects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const listed = await service.listProjectWorktrees(projectId);
    const detachedPath = await git(detached, 'rev-parse', '--show-toplevel');
    expect(listed.repositories[0].worktrees.some((entry) => entry.worktreePath === detachedPath && entry.detached)).toBe(true);

    const repositoryPath = listed.repositories[0].repositoryPath;
    const selection = await service.createManagedSelection({
      projectId,
      ownerKind: 'task',
      ownerId: 'owner-full-id',
      baseBranches: { [repositoryPath]: 'main' },
    });
    expect(selection.members[0].branch).toBe('lilka/task-owner-full-id');
    expect(selection.members[0].managed).toBe(true);
    await service.removeManagedSelection(selection);
  });

  it('creates managed worktrees with a user-chosen branch name and cleans them up', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-named-'));
    const managed = await mkdtemp(join(tmpdir(), 'lilka-named-managed-'));
    roots.push(root, managed);
    process.env.LILKA_WORKTREE_ROOT = managed;
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'README.md'), 'base\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    const projects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const repositoryPath = (await service.defaultSelection(projectId)).members[0].repositoryPath;

    // A blank/unusable name falls back to the auto-generated managed branch.
    const fallback = await service.createManagedSelection({
      projectId,
      ownerKind: 'conversation',
      ownerId: 'named-owner',
      baseBranches: { [repositoryPath]: 'main' },
      branchNames: { [repositoryPath]: '   ' },
    });
    expect(fallback.members[0].branch).toBe('lilka/chat-named-owner');
    await service.removeManagedSelection(fallback);

    // A valid custom name is sanitized and used verbatim; the worktree stays
    // managed (path under the managed root) so cleanup still owns it.
    const named = await service.createManagedSelection({
      projectId,
      ownerKind: 'conversation',
      ownerId: 'named-owner',
      baseBranches: { [repositoryPath]: 'main' },
      branchNames: { [repositoryPath]: 'minha feature nova' },
    });
    expect(named.members[0].branch).toBe('minha-feature-nova');
    expect(named.members[0].managed).toBe(true);
    expect(named.members[0].worktreePath.startsWith(await realpath(managed))).toBe(true);
    const cleaned = await service.cleanupOwnedSelection('conversation', 'named-owner', named);
    expect(cleaned).toEqual([expect.objectContaining({ outcome: 'removed' })]);

    // A custom name colliding with a pre-existing local branch is rejected up front.
    await git(root, 'branch', 'develop');
    await expect(
      service.createManagedSelection({
        projectId,
        ownerKind: 'conversation',
        ownerId: 'named-owner-2',
        baseBranches: { [repositoryPath]: 'main' },
        branchNames: { [repositoryPath]: 'develop' },
      }),
    ).rejects.toThrow('Já existe uma branch chamada "develop"');
  });

  it('deletes a project worktree together with its branch and falls back to the main checkout', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-delete-wt-'));
    const managed = await mkdtemp(join(tmpdir(), 'lilka-delete-wt-managed-'));
    roots.push(root, managed);
    process.env.LILKA_WORKTREE_ROOT = managed;
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'README.md'), 'base\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    await git(root, 'branch', 'feature/login');
    const state: { workspaceSelection: unknown } = { workspaceSelection: null };
    const projects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: state.workspaceSelection }),
      update: async (_id: string, patch: { workspaceSelection: unknown }) => {
        state.workspaceSelection = patch.workspaceSelection;
        return { affected: 1 };
      },
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const repositoryPath = (await service.defaultSelection(projectId)).members[0].repositoryPath;

    // Creating a worktree for an existing branch checks it out instead of branching again.
    const created = await service.createProjectWorktree({ projectId, repositoryPath, baseBranch: 'feature/login', branchName: 'feature/login' });
    expect(created.branch).toBe('feature/login');
    await service.setProjectSelection(projectId, { version: 1, members: [created] });

    const listed = (await service.listProjectWorktrees(projectId)).repositories[0].worktrees;
    const main = listed.find((entry) => entry.isMain);
    // The primary checkout never reports `clean`; the fresh worktree does (all commits exist on main).
    expect(main?.clean).toBeUndefined();
    expect(listed.find((entry) => entry.worktreePath === created.worktreePath)?.clean).toBe(true);
    await expect(service.deleteProjectWorktree({ projectId, repositoryPath, worktreePath: main?.worktreePath ?? '' })).rejects.toThrow('checkout principal');

    await writeFile(join(created.worktreePath, 'dirty.txt'), 'wip\n');
    expect((await service.listProjectWorktrees(projectId)).repositories[0].worktrees.find((entry) => entry.worktreePath === created.worktreePath)?.clean).toBe(
      false,
    );
    await expect(service.deleteProjectWorktree({ projectId, repositoryPath, worktreePath: created.worktreePath })).rejects.toThrow('não commitadas');
    await rm(join(created.worktreePath, 'dirty.txt'));

    // A commit that exists nowhere else (no remotes, no other local branch) blocks deletion too.
    await writeFile(join(created.worktreePath, 'local.txt'), 'only here\n');
    await git(created.worktreePath, 'add', '.');
    await git(created.worktreePath, 'commit', '-m', 'local only');
    await expect(service.deleteProjectWorktree({ projectId, repositoryPath, worktreePath: created.worktreePath })).rejects.toThrow('push');
    await git(root, 'merge', '--ff-only', 'feature/login');

    const result = await service.deleteProjectWorktree({ projectId, repositoryPath, worktreePath: created.worktreePath });
    expect(result).toEqual({ repositoryPath, worktreePath: created.worktreePath, branch: 'feature/login', branchDeleted: true });
    expect((await git(root, 'branch', '--list', 'feature/login')).trim()).toBe('');
    expect((await git(root, 'worktree', 'list', '--porcelain')).includes(created.worktreePath)).toBe(false);
    const selection = state.workspaceSelection as { members: Array<{ worktreePath: string }> };
    expect(selection.members[0].worktreePath).toBe(main?.worktreePath);
  });

  it('builds one logical workspace for multiple repositories and rejects sibling paths', async () => {
    const container = await mkdtemp(join(tmpdir(), 'lilka-multi-repo-'));
    const bundleRoot = await mkdtemp(join(tmpdir(), 'lilka-bundles-'));
    roots.push(container, bundleRoot);
    process.env.LILKA_WORKSPACE_BUNDLE_ROOT = bundleRoot;
    for (const name of ['api', 'web']) {
      const repository = join(container, name);
      await mkdir(repository, { recursive: true });
      await git(repository, 'init', '-b', 'main');
      await git(repository, 'config', 'user.email', 'test@lilka.local');
      await git(repository, 'config', 'user.name', 'Lilka Test');
      await writeFile(join(repository, 'README.md'), `${name}\n`);
      await git(repository, 'add', '.');
      await git(repository, 'commit', '-m', 'initial');
    }
    const projects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: container, workspaceSelection: null }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const selection = await service.defaultSelection(projectId);
    expect(selection.members.map((member) => member.repositoryRelativePath).sort()).toEqual(['api', 'web']);
    await writeFile(join(container, 'api', 'README.md'), 'api changed\n');
    await writeFile(join(container, 'web', 'README.md'), 'web changed\n');
    const apiRepositoryPath = selection.members.find((member) => member.repositoryRelativePath === 'api')?.repositoryPath;
    expect(apiRepositoryPath).toBeTruthy();
    const apiChanges = await service.queryChanges(projectId, selection, apiRepositoryPath);
    expect(apiChanges.changes.map((change) => change.repositoryRelativePath)).toEqual(['api']);
    expect(apiChanges.changes.map((change) => change.path)).toEqual(['README.md']);
    await expect(service.queryChanges(projectId, selection, join(container, 'missing'))).rejects.toThrow('não pertence ao workspace');
    const bundle = await service.resolveExecutionPath('task', 'multi', selection);
    expect(await Bun.file(join(bundle, 'api', 'README.md')).text()).toBe('api changed\n');
    expect(await Bun.file(join(bundle, 'web', 'README.md')).text()).toBe('web changed\n');
    await unlink(join(bundle, 'api'));
    await symlink(join(container, 'web'), join(bundle, 'api'), 'dir');
    await service.resolveExecutionPath('task', 'multi', selection);
    expect(await Bun.file(join(bundle, 'api', 'README.md')).text()).toBe('api changed\n');
    await expect(
      service.setProjectSelection(projectId, {
        version: 1,
        members: selection.members.map((member, index) => (index === 0 ? { ...member, repositoryPath: tmpdir() } : member)),
      }),
    ).rejects.toThrow();
  });

  it('opens interactive terminals at the project folder for composite workspaces', async () => {
    const container = await mkdtemp(join(tmpdir(), 'lilka-terminal-container-'));
    const repository = join(container, 'postiz');
    roots.push(container, repository);
    await mkdir(repository, { recursive: true });
    await git(repository, 'init', '-b', 'main');
    await git(repository, 'config', 'user.email', 'test@lilka.local');
    await git(repository, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(repository, 'README.md'), 'postiz\n');
    await git(repository, 'add', '.');
    await git(repository, 'commit', '-m', 'initial');
    const canonicalContainer = await realpath(container);
    const canonicalRepository = await realpath(repository);
    const projects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: canonicalContainer, workspaceSelection: null }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());

    const cwd = await service.resolveInteractiveTerminalPath(projectId, {
      worktreePath: canonicalRepository,
      repositoryPath: canonicalRepository,
    });

    expect(cwd).toBe(canonicalContainer);
  });

  it('opens interactive terminals in a registered checkout without task bundles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-terminal-checkout-'));
    roots.push(root);
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'README.md'), 'base\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    const canonicalRoot = await realpath(root);
    const projects = {
      findOneBy: async () => ({
        id: projectId,
        localFolderPath: canonicalRoot,
        workspaceSelection: {
          version: 1,
          members: [
            {
              repositoryPath: canonicalRoot,
              repositoryRelativePath: '.',
              worktreePath: join(root, '.lilka', 'worktrees', 'stale-managed'),
              branch: 'feature/old',
              detached: false,
              managed: true,
            },
          ],
        },
      }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());

    const cwd = await service.resolveInteractiveTerminalPath(projectId, { worktreePath: canonicalRoot });

    expect(cwd).toBe(canonicalRoot);
  });

  it('removes clean managed worktrees and preserves dirty worktrees as recoverable orphans', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-cleanup-repo-'));
    const managed = await mkdtemp(join(tmpdir(), 'lilka-cleanup-managed-'));
    roots.push(root, managed);
    process.env.LILKA_WORKTREE_ROOT = managed;
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'README.md'), 'base\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    const projects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const repositoryPath = (await service.defaultSelection(projectId)).members[0].repositoryPath;
    const clean = await service.createManagedSelection({
      projectId,
      ownerKind: 'conversation',
      ownerId: 'clean-owner',
      baseBranches: { [repositoryPath]: 'main' },
    });
    const cleanResult = await service.cleanupOwnedSelection('conversation', 'clean-owner', clean);
    expect(cleanResult).toEqual([expect.objectContaining({ outcome: 'removed' })]);

    const dirty = await service.createManagedSelection({
      projectId,
      ownerKind: 'task',
      ownerId: 'dirty-owner',
      baseBranches: { [repositoryPath]: 'main' },
    });
    await writeFile(join(dirty.members[0].worktreePath, 'untracked.txt'), 'keep me\n');
    const dirtyResult = await service.cleanupOwnedSelection('task', 'dirty-owner', dirty);
    expect(dirtyResult).toEqual([expect.objectContaining({ outcome: 'preserved', reason: 'dirty' })]);
    expect(await Bun.file(join(dirty.members[0].worktreePath, 'untracked.txt')).exists()).toBe(true);
  });

  it('creates project-scoped worktrees from a base branch with owner-independent naming', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-project-wt-repo-'));
    const managed = await mkdtemp(join(tmpdir(), 'lilka-project-wt-managed-'));
    roots.push(root, managed);
    process.env.LILKA_WORKTREE_ROOT = managed;
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'README.md'), 'base\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    const project: any = { id: projectId, localFolderPath: root, workspaceSelection: null };
    const projects = {
      findOneBy: async () => project,
      update: async (_id: string, update: any) => {
        Object.assign(project, update);
        return { affected: 1 };
      },
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const repositoryPath = (await service.defaultSelection(projectId)).members[0].repositoryPath;

    const created = await service.createProjectWorktree({ projectId, repositoryPath, baseBranch: 'main', branchName: 'feature/new work' });
    expect(created.branch).toBe('feature/new-work');
    expect(created.managed).toBe(true);
    expect(created.baseBranch).toBe('main');
    await service.setProjectSelection(projectId, { version: 1, members: [created] });
    const listed = await service.listProjectWorktrees(projectId);
    expect(listed.repositories[0].worktrees.find((entry) => entry.worktreePath === created.worktreePath)?.baseBranch).toBe('main');
    expect(listed.repositories[0].worktrees.some((entry) => entry.branch === 'feature/new-work')).toBe(true);
    await service.setProjectSelection(projectId, await service.defaultSelection(projectId));
    const afterSwitch = await service.listProjectWorktrees(projectId);
    expect(afterSwitch.repositories[0].worktrees.find((entry) => entry.worktreePath === created.worktreePath)?.baseBranch).toBe('main');

    // Derives a branch name from the base branch when none is provided.
    await git(root, 'branch', 'release');
    const derived = await service.createProjectWorktree({ projectId, repositoryPath, baseBranch: 'release' });
    expect(derived.branch).toBe('release');

    await service.removeManagedSelection({ version: 1, members: [created, derived] });
  });

  it('rejects invalid project worktree creation inputs', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-project-wt-invalid-'));
    const managed = await mkdtemp(join(tmpdir(), 'lilka-project-wt-invalid-managed-'));
    roots.push(root, managed);
    process.env.LILKA_WORKTREE_ROOT = managed;
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'README.md'), 'base\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');
    const projects = {
      findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }),
      update: async () => ({ affected: 1 }),
    } as never;
    const owners = { find: async () => [], findOneBy: async () => null, update: async () => ({ affected: 1 }) } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const repositoryPath = (await service.defaultSelection(projectId)).members[0].repositoryPath;

    await expect(service.createProjectWorktree({ projectId, repositoryPath: tmpdir(), baseBranch: 'main' })).rejects.toThrow('não pertence ao projeto');
    await expect(service.createProjectWorktree({ projectId, repositoryPath, baseBranch: 'does-not-exist' })).rejects.toThrow('Branch-base não encontrada');

    const first = await service.createProjectWorktree({ projectId, repositoryPath, baseBranch: 'main', branchName: 'dup' });
    await expect(service.createProjectWorktree({ projectId, repositoryPath, baseBranch: 'main', branchName: 'dup' })).rejects.toThrow(
      'já está aberta em outro worktree',
    );
    await service.removeManagedSelection({ version: 1, members: [first] });
  });
});

describe('plain project execution workspace', () => {
  it('resolves an empty selection to the authoritative project folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-plain-task-'));
    roots.push(root);
    const projects = { findOneBy: async () => ({ id: projectId, localFolderPath: root }) } as never;
    const owners = { find: async () => [] } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const selection = await service.currentSelection(projectId);
    expect(selection.members).toEqual([]);
    expect(await service.resolveProjectExecutionPath(projectId, 'task', 'plain-task', selection)).toBe(await realpath(root));
  });
  it('rejects empty selections for a Git project', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-git-task-'));
    roots.push(root);
    await git(root, 'init', '-b', 'main');
    const projects = { findOneBy: async () => ({ id: projectId, localFolderPath: root }) } as never;
    const owners = { find: async () => [] } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    await expect(service.resolveProjectExecutionPath(projectId, 'task', 'git-task', { version: 1, members: [] })).rejects.toThrow('Selecione um checkout');
  });
});
