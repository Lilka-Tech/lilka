import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { DataSource } from 'typeorm';
import { RemoteGitBranchService } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch.service';
import { RemoteGitBranchSessionStore } from '@/server/lilka/projects/remote-branches/domain/services/remote-git-branch-session.store';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
  });
  return stdout.trim();
}

describe('RemoteGitBranchService', () => {
  let tempRoot: string;
  let bareRemoteDir: string;
  let bareRemoteUrl: string;
  let userCheckoutDir: string;
  let sessionsDir: string;
  let dataSource: DataSource;
  let service: RemoteGitBranchService;
  let projectRecord: Record<string, unknown> | null;

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'lilka-remote-git-test-'));
    bareRemoteDir = join(tempRoot, 'remote.git');
    bareRemoteUrl = `file://${bareRemoteDir}`;
    userCheckoutDir = join(tempRoot, 'user-local');
    sessionsDir = join(tempRoot, 'sessions');

    await execFileAsync('git', ['init', '--bare', '--initial-branch=main', bareRemoteDir]);
    await execFileAsync('git', ['clone', bareRemoteUrl, userCheckoutDir]);
    await git(userCheckoutDir, ['config', 'user.name', 'Test User']);
    await git(userCheckoutDir, ['config', 'user.email', 'test@example.com']);
    await writeFile(join(userCheckoutDir, 'README.md'), '# Demo Repo\nLine two\nLine three\n', 'utf8');
    await writeFile(join(userCheckoutDir, 'app.ts'), 'export const greeting = "hello";\n', 'utf8');
    await git(userCheckoutDir, ['add', '.']);
    await git(userCheckoutDir, ['commit', '-m', 'chore: initial commit']);
    await git(userCheckoutDir, ['push', '-u', 'origin', 'main']);

    dataSource = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: false,
    });
    await dataSource.initialize();

    projectRecord = {
      id: 'proj-1',
      localFolderPath: userCheckoutDir,
      gitOrigins: [
        {
          ref: 'git-origin:primary',
          name: 'demo-repo',
          remoteUrl: bareRemoteUrl,
          defaultBranch: 'main',
          source: 'auto',
          repositoryRelativePath: '.',
        },
      ],
    };

    const logger = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as never;
    const projectsRepo = {
      findOneBy: async ({ id }: { id: string }) => (projectRecord && projectRecord.id === id ? projectRecord : null),
    } as never;
    const store = new RemoteGitBranchSessionStore(dataSource);
    service = new RemoteGitBranchService(logger, projectsRepo, store, {
      sessionsRootDir: sessionsDir,
      allowFileRemotes: true,
    });
  });

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    await rm(tempRoot, { recursive: true, force: true });
  });

  it('lists branches, creates a new branch, edits/tests locally without touching user checkout, and publishes directly to remote', async () => {
    const scope = { projectId: 'proj-1', conversationId: 'conv-1' };

    const listed = await service.listBranches(scope);
    expect(listed.defaultBranch).toBe('main');
    expect(listed.branches).toEqual(['main']);
    expect(listed.activeBranch).toBeNull();

    const used = await service.useBranch(scope, { branch: 'feat/agent-work' });
    expect(used.branch).toBe('feat/agent-work');
    expect(used.baseBranch).toBe('main');
    expect(used.created).toBe(true);
    expect(used.dirty).toBe(false);
    // Internal cache path must not leak in the response payload.
    expect(JSON.stringify(used)).not.toContain(sessionsDir);

    const files = await service.listFiles(scope);
    expect(files).toContain('README.md');
    expect(files).toContain('app.ts');

    const readme = await service.readFile(scope, { path: 'README.md', startLine: 1, endLine: 2 });
    expect(readme).toBe('# Demo Repo\nLine two');

    await service.editFile(scope, { path: 'app.ts', oldText: '"hello"', newText: '"hello from agent"' });
    await service.writeFile(scope, { path: 'src/util.ts', content: 'export const answer = 42;\n' });

    const matches = await service.searchCode(scope, { query: 'hello from agent' });
    expect(matches).toContain('app.ts:1:');
    expect(matches).not.toContain(sessionsDir);

    const cmd = await service.runCommand(scope, { command: 'pwd && ls src/util.ts' });
    expect(cmd.exitCode).toBe(0);
    expect(cmd.output).toContain('src/util.ts');
    expect(cmd.output).not.toContain(sessionsDir);

    // User's local checkout must remain 100% untouched.
    expect(await git(userCheckoutDir, ['branch', '--show-current'])).toBe('main');
    expect(await git(userCheckoutDir, ['status', '--porcelain'])).toBe('');
    expect(await readFile(join(userCheckoutDir, 'app.ts'), 'utf8')).toBe('export const greeting = "hello";\n');

    const statusBeforePublish = await service.getStatus(scope);
    expect(statusBeforePublish.active).toBe(true);
    expect(statusBeforePublish.branch).toBe('feat/agent-work');
    expect(statusBeforePublish.branchDrift).toBe(false);
    expect(statusBeforePublish.dirty).toBe(true);

    const published = await service.publishBranch(scope, { message: 'feat: update greeting and add util' });
    expect(published.published).toBe(true);
    expect(published.branch).toBe('feat/agent-work');
    expect(published.committedFiles.sort()).toEqual(['app.ts', 'src/util.ts']);
    expect(published.commitSha).toBeTruthy();

    // Verify commit landed directly on bare remote branch.
    const remoteTip = await git(bareRemoteDir, ['rev-parse', 'refs/heads/feat/agent-work']);
    expect(remoteTip).toBe(published.commitSha);
    const remoteFile = await git(bareRemoteDir, ['show', 'refs/heads/feat/agent-work:app.ts']);
    expect(remoteFile).toBe('export const greeting = "hello from agent";');
  });

  it('allows publishing directly to main without branch restrictions and blocks push when HEAD drifts', async () => {
    const scope = { projectId: 'proj-1', conversationId: 'conv-main' };
    await service.useBranch(scope, { branch: 'main' });
    await service.editFile(scope, { path: 'README.md', startLine: 2, endLine: 2, content: 'Updated on main' });

    const published = await service.publishBranch(scope, { message: 'docs: update main directly' });
    expect(published.published).toBe(true);
    expect(published.branch).toBe('main');
    expect(await git(bareRemoteDir, ['show', 'refs/heads/main:README.md'])).toContain('Updated on main');

    // Simulate branch drift via shell command -> publishBranch must refuse with BRANCH_MISMATCH.
    await service.runCommand(scope, { command: 'git checkout -b accidental-branch' });
    const status = await service.getStatus(scope);
    expect(status.branchDrift).toBe(true);
    expect(status.actualBranch).toBe('accidental-branch');

    await service.writeFile(scope, { path: 'drift.txt', content: 'oops\n' });
    await expect(service.publishBranch(scope, { message: 'should fail' })).rejects.toThrow(/BRANCH_MISMATCH/);
  });

  it('supports two concurrent agent sessions on the same branch without worktree conflicts and syncs remote changes', async () => {
    const scopeA = { projectId: 'proj-1', conversationId: 'conv-a' };
    const scopeB = { projectId: 'proj-1', conversationId: 'conv-b' };

    await Promise.all([service.useBranch(scopeA, { branch: 'main' }), service.useBranch(scopeB, { branch: 'main' })]);

    await service.writeFile(scopeA, { path: 'from-a.txt', content: 'hello A\n' });
    const pubA = await service.publishBranch(scopeA, { message: 'feat: add from-a' });
    expect(pubA.published).toBe(true);

    const syncedB = await service.syncBranch(scopeB, { strategy: 'ff-only' });
    expect(syncedB.updated).toBe(true);
    expect(await service.readFile(scopeB, { path: 'from-a.txt' })).toBe('hello A\n');
  });

  it('protects against switching branches with dirty changes unless reset is true and cleans up on owner delete', async () => {
    const scope = { projectId: 'proj-1', conversationId: 'conv-dirty' };
    await service.useBranch(scope, { branch: 'feat/one' });
    await service.writeFile(scope, { path: 'wip.txt', content: 'draft\n' });

    await expect(service.useBranch(scope, { branch: 'feat/two' })).rejects.toThrow(/DIRTY_CHECKOUT/);

    const switched = await service.useBranch(scope, { branch: 'feat/two', reset: true });
    expect(switched.branch).toBe('feat/two');
    expect(switched.dirty).toBe(false);

    await service.deleteFile(scope, { path: 'app.ts' });
    expect((await service.getStatus(scope)).files.some((file) => file.path === 'app.ts')).toBe(true);

    // Path traversal outside repository must fail.
    await expect(service.readFile(scope, { path: '../../etc/passwd' })).rejects.toThrow(/outside the repository root|Path not found/);

    const checkoutPath = await service.resolveActiveCheckoutPath(scope);
    expect(checkoutPath).toBeTruthy();
    await service.cleanupOwner('conversation', 'conv-dirty');
    expect(await service.resolveActiveCheckoutPath(scope)).toBeNull();
  });

  it('disambiguates multi-repo gitOrigins and falls back to localFolderPath origin when gitOrigins is empty', async () => {
    projectRecord = {
      id: 'proj-multi',
      localFolderPath: null,
      gitOrigins: [
        { ref: 'origin-api', name: 'api', remoteUrl: bareRemoteUrl, defaultBranch: 'main', source: 'manual', repositoryRelativePath: 'api' },
        { ref: 'origin-web', name: 'web', remoteUrl: bareRemoteUrl, defaultBranch: 'main', source: 'manual', repositoryRelativePath: 'web' },
      ],
    };

    const scopeMulti = { projectId: 'proj-multi', conversationId: 'conv-multi' };
    await expect(service.useBranch(scopeMulti, { branch: 'feat/api' })).rejects.toThrow(/Multiple Git repositories/);
    const okMulti = await service.useBranch(scopeMulti, { branch: 'feat/api', repository: 'api' });
    expect(okMulti.repository).toBe('api');

    // Fallback when gitOrigins is empty: discovers origin from localFolderPath.
    projectRecord = {
      id: 'proj-fallback',
      localFolderPath: userCheckoutDir,
      gitOrigins: [],
    };
    const scopeFallback = { projectId: 'proj-fallback', conversationId: 'conv-fallback' };
    const okFallback = await service.useBranch(scopeFallback, { branch: 'feat/fallback' });
    expect(okFallback.branch).toBe('feat/fallback');
  });
});
