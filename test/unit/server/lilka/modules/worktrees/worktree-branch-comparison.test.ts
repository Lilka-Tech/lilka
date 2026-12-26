import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DiffParserService } from '@/server/lilka/projects/worktrees/domain/services/diff-parser.service';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';

const roots: string[] = [];
const projectId = '11111111-1111-4111-8111-111111111111';

async function git(cwd: string, ...args: string[]) {
  const proc = Bun.spawn(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (exitCode !== 0) throw new Error(stderr || stdout);
  return stdout.trim();
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('WorktreeService PR-style merge-base branch comparison', () => {
  it('diffs only branch changes since merge-base and includes working-tree + untracked edits on the checked-out head branch', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-merge-base-'));
    roots.push(root);
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'shared.txt'), 'original\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'initial');

    // Create feature branch with a committed change.
    await git(root, 'checkout', '-b', 'feature');
    await writeFile(join(root, 'feature.txt'), 'committed on feature\n');
    await writeFile(join(root, 'shared.txt'), 'updated on feature\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'feature commit');

    // Advance main independently (must NOT show up in merge-base PR diff!).
    await git(root, 'checkout', 'main');
    await writeFile(join(root, 'base-only.txt'), 'main moved forward\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'main advance');

    // Switch back to feature and add staged, unstaged, and untracked changes.
    await git(root, 'checkout', 'feature');
    await writeFile(join(root, 'staged-wip.txt'), 'staged on feature\n');
    await git(root, 'add', 'staged-wip.txt');
    await writeFile(join(root, 'feature.txt'), 'committed on feature\nunstaged edit on feature\n');
    await writeFile(join(root, 'untracked-wip.txt'), 'brand new untracked\n');

    const projects = { findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }) } as never;
    const owners = { find: async () => [], findOneBy: async () => null } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const selection = await service.defaultSelection(projectId);

    // 1. PR-style merge-base WITH working tree on checked-out branch `feature`:
    //    Includes committed feature edits, staged/unstaged edits, and untracked files,
    //    while excluding `base-only.txt` from main.
    const prWithWorkingTree = await service.queryChanges(projectId, selection, undefined, {
      baseBranch: 'main',
      headBranch: 'feature',
      mode: 'merge-base',
      includeWorkingTree: true,
    });
    expect(prWithWorkingTree.changes.map((entry) => entry.path).sort()).toEqual(['feature.txt', 'shared.txt', 'staged-wip.txt', 'untracked-wip.txt']);
    expect(
      prWithWorkingTree.changes
        .find((entry) => entry.path === 'feature.txt')
        ?.hunks.flatMap((h) => h.lines)
        .some((line) => line.type === '+' && line.content === 'unstaged edit on feature'),
    ).toBe(true);
    expect(prWithWorkingTree.changes.find((entry) => entry.path === 'untracked-wip.txt')?.changeArea).toBe('untracked');

    // 2. PR-style merge-base WITHOUT working tree: only committed feature changes, no base-only.txt, no WIP files.
    const prCommittedOnly = await service.queryChanges(projectId, selection, undefined, {
      baseBranch: 'main',
      headBranch: 'feature',
      mode: 'merge-base',
      includeWorkingTree: false,
    });
    expect(prCommittedOnly.changes.map((entry) => entry.path).sort()).toEqual(['feature.txt', 'shared.txt']);
    expect(
      prCommittedOnly.changes
        .find((entry) => entry.path === 'feature.txt')
        ?.hunks.flatMap((h) => h.lines)
        .some((line) => line.content === 'unstaged edit on feature'),
    ).toBe(false);

    // 3. Direct mode (or omitted mode) retains backwards-compatible 2-dot snapshot diff (includes base-only.txt).
    const directDiff = await service.queryChanges(projectId, selection, undefined, {
      baseBranch: 'main',
      headBranch: 'feature',
    });
    expect(directDiff.changes.map((entry) => entry.path).sort()).toEqual(['base-only.txt', 'feature.txt', 'shared.txt']);

    // 4. When headBranch is NOT the checked-out branch (headBranch='main' while on 'feature'),
    //    includeWorkingTree must NOT leak feature's working-tree edits into main's diff.
    const nonCheckedOutHead = await service.queryChanges(projectId, selection, undefined, {
      baseBranch: 'feature',
      headBranch: 'main',
      mode: 'merge-base',
      includeWorkingTree: true,
    });
    expect(nonCheckedOutHead.changes.map((entry) => entry.path).sort()).toEqual(['base-only.txt']);

    // 5. Strict ref validation still rejects option/range injection in merge-base mode.
    await expect(
      service.queryChanges(projectId, selection, undefined, {
        baseBranch: '--output=bad',
        headBranch: 'feature',
        mode: 'merge-base',
        includeWorkingTree: true,
      }),
    ).rejects.toThrow();
    await expect(
      service.queryChanges(projectId, selection, undefined, {
        baseBranch: 'main..feature',
        headBranch: 'feature',
        mode: 'merge-base',
        includeWorkingTree: true,
      }),
    ).rejects.toThrow();
  });

  it('falls back gracefully to baseBranch when branches have unrelated histories', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-unrelated-'));
    roots.push(root);
    await git(root, 'init', '-b', 'main');
    await git(root, 'config', 'user.email', 'test@lilka.local');
    await git(root, 'config', 'user.name', 'Lilka Test');
    await writeFile(join(root, 'main.txt'), 'main root\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'main root');

    await git(root, 'checkout', '--orphan', 'orphan-branch');
    await git(root, 'rm', '-rf', '.');
    await writeFile(join(root, 'orphan.txt'), 'orphan root\n');
    await git(root, 'add', '.');
    await git(root, 'commit', '-m', 'orphan root');

    const projects = { findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }) } as never;
    const owners = { find: async () => [], findOneBy: async () => null } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const selection = await service.defaultSelection(projectId);

    const diff = await service.queryChanges(projectId, selection, undefined, {
      baseBranch: 'main',
      headBranch: 'orphan-branch',
      mode: 'merge-base',
      includeWorkingTree: true,
    });
    expect(diff.changes.map((entry) => entry.path).sort()).toEqual(['main.txt', 'orphan.txt']);
  });

  it('allows single-repository queryChanges on multi-repo workspaces without sending every repository member', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-multirepo-single-'));
    roots.push(root);
    const repoA = join(root, 'repo-a');
    const repoB = join(root, 'repo-b');
    const { mkdir } = await import('node:fs/promises');
    await mkdir(repoA, { recursive: true });
    await mkdir(repoB, { recursive: true });
    for (const repo of [repoA, repoB]) {
      await git(repo, 'init', '-b', 'main');
      await git(repo, 'config', 'user.email', 'test@lilka.local');
      await git(repo, 'config', 'user.name', 'Lilka Test');
      await writeFile(join(repo, 'index.ts'), 'export const v = 1;\n');
      await git(repo, 'add', '.');
      await git(repo, 'commit', '-m', 'init');
    }
    await writeFile(join(repoA, 'index.ts'), 'export const v = 2;\n');
    await writeFile(join(repoB, 'other.ts'), 'export const b = true;\n');

    const projects = { findOneBy: async () => ({ id: projectId, localFolderPath: root, workspaceSelection: null }) } as never;
    const owners = { find: async () => [], findOneBy: async () => null } as never;
    const service = new WorktreeService(projects, owners, owners, new DiffParserService());
    const fullSelection = await service.defaultSelection(projectId);
    expect(fullSelection.members).toHaveLength(2);

    const repoAMember = fullSelection.members.find((m) => m.repositoryRelativePath === 'repo-a');
    expect(repoAMember).toBeDefined();
    if (!repoAMember) throw new Error('missing repoA member');

    // Single-member selection avoids HTTP 431 on large multi-repo workspaces.
    const singleMemberResult = await service.queryChanges(projectId, { version: 1, members: [repoAMember] }, repoAMember.repositoryPath);
    expect(singleMemberResult.changes.map((c) => c.path)).toEqual(['index.ts']);

    // Omitted selection also resolves the requested repository server-side.
    const omittedSelectionResult = await service.queryChanges(projectId, undefined, repoAMember.repositoryPath);
    expect(omittedSelectionResult.changes.map((c) => c.path)).toEqual(['index.ts']);
  });
});
