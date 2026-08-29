import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChangeScopeStatus } from '@/server/lilka/change-scopes/domain/enums/change-scope.enum';
import { GitMutationGrantService } from '@/server/lilka/tig/domain/services/git-mutation-grant.service';
import { TigGitGatewayService } from '@/server/lilka/tig/domain/services/tig-git-gateway.service';

const directories: string[] = [];
const git = (cwd: string, ...args: string[]) => {
  const result = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
};

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function fixture() {
  const repository = mkdtempSync(join(tmpdir(), 'lilka-tig-base-repo-'));
  const workspace = mkdtempSync(join(tmpdir(), 'lilka-tig-base-worktree-'));
  rmSync(workspace, { recursive: true, force: true });
  directories.push(repository, workspace);
  git(repository, 'init', '-b', 'main');
  git(repository, 'config', 'user.name', 'Test');
  git(repository, 'config', 'user.email', 'test@example.com');
  writeFileSync(join(repository, 'base.txt'), 'main\n');
  git(repository, 'add', '.');
  git(repository, 'commit', '-m', 'main');
  git(repository, 'switch', '-c', 'feature');
  writeFileSync(join(repository, 'feature.txt'), 'feature\n');
  git(repository, 'add', '.');
  git(repository, 'commit', '-m', 'feature');
  const featureHead = git(repository, 'rev-parse', 'HEAD');
  git(repository, 'switch', 'main');
  git(repository, 'worktree', 'add', '--detach', workspace, featureHead);

  const scope = { id: 'scope-1', status: ChangeScopeStatus.ACTIVE, tigSessionId: 'session-1' };
  const session = {
    id: 'session-1',
    scopeId: scope.id,
    rootId: 'root-1',
    rootMemberId: 'member-1',
    repositoryId: 'repo-1',
    driver: 'git',
    workspacePath: workspace,
    baseCheckpointId: 'base-1',
    currentCheckpointId: 'base-1',
    baseBranch: 'feature',
  };
  const operationRows: Array<Record<string, unknown>> = [];
  const sessionUpdates: Array<Record<string, unknown>> = [];
  const scopeUpdates: Array<Record<string, unknown>> = [];
  const repositoryUpdates: Array<Record<string, unknown>> = [];
  let checkpoint = 0;
  let integrationCount = 0;
  const service = new TigGitGatewayService(
    {
      create: (value: Record<string, unknown>) => value,
      save: async (value: Record<string, unknown>) => {
        if (!operationRows.includes(value)) operationRows.push(value);
        return value;
      },
    } as never,
    {
      findOneBy: async () => scope,
      update: async (_id: string, value: Record<string, unknown>) => {
        scopeUpdates.push(value);
      },
    } as never,
    {
      findOneBy: async () => session,
      findOneByOrFail: async () => session,
      update: async (_id: string, value: Record<string, unknown>) => {
        sessionUpdates.push(value);
        Object.assign(session, value);
      },
    } as never,
    {
      update: async (_where: unknown, value: Record<string, unknown>) => {
        repositoryUpdates.push(value);
      },
    } as never,
    { count: async () => 0 } as never,
    new GitMutationGrantService(),
    {
      capture: async () => {
        checkpoint += 1;
        const head = git(workspace, 'rev-parse', 'HEAD');
        return { id: `checkpoint-${checkpoint}`, checkpointCommitSha: head, gitHeadSha: head };
      },
    } as never,
    {
      integrate: async () => {
        integrationCount += 1;
        return { integrated: true };
      },
    } as never,
  );
  return { repository, workspace, service, operationRows, sessionUpdates, scopeUpdates, repositoryUpdates, integrationCount: () => integrationCount };
}

describe('TIG logical Git base switch', () => {
  it('selects a branch already attached to the original checkout while the TIG workspace stays detached', async () => {
    const state = fixture();
    const rootHeadBefore = git(state.repository, 'rev-parse', 'main');

    await state.service.switchScopeBase({ scopeId: 'scope-1', repositoryId: 'repo-1', branch: 'main' });

    expect(git(state.workspace, 'rev-parse', 'HEAD')).toBe(rootHeadBefore);
    expect(Bun.spawnSync(['git', 'symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: state.workspace }).exitCode).not.toBe(0);
    expect(state.sessionUpdates.at(-1)).toMatchObject({ baseBranch: 'main', baseCheckpointId: 'checkpoint-2', currentCheckpointId: 'checkpoint-2' });
    expect(state.repositoryUpdates).toHaveLength(1);
    expect(state.operationRows[0]).toMatchObject({ authorizationSource: 'USER_UI', operation: 'checkout', status: 'succeeded' });
    expect(git(state.repository, 'symbolic-ref', '--short', 'HEAD')).toBe('main');
    expect(state.integrationCount()).toBe(0);
  }, 20_000);

  it('blocks a dirty workspace without moving its baseline', async () => {
    const state = fixture();
    writeFileSync(join(state.workspace, 'dirty.txt'), 'dirty\n');

    await expect(state.service.switchScopeBase({ scopeId: 'scope-1', repositoryId: 'repo-1', branch: 'main' })).rejects.toThrow(/alterações locais/i);
    expect(state.sessionUpdates).toHaveLength(0);
    expect(state.scopeUpdates).toHaveLength(0);
    expect(state.operationRows).toHaveLength(0);
  }, 20_000);

  it('creates a user commit from the UI inside the isolated workspace', async () => {
    const state = fixture();
    writeFileSync(join(state.workspace, 'ui.txt'), 'from ui\n');

    await state.service.runUiAction({ scopeId: 'scope-1', repositoryId: 'repo-1', action: 'commit', message: 'feat: alteração pela UI' });

    expect(git(state.workspace, 'log', '-1', '--pretty=%s')).toBe('feat: alteração pela UI');
    expect(git(state.workspace, 'status', '--porcelain')).toBe('');
    expect(state.operationRows[0]).toMatchObject({ authorizationSource: 'USER_UI', operation: 'commit', status: 'succeeded' });
    expect(state.integrationCount()).toBe(1);
  }, 20_000);
});
