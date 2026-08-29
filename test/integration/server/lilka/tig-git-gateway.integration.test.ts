import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitMutationGrantService } from '@/server/lilka/tig/domain/services/git-mutation-grant.service';
import { TigCheckpointService } from '@/server/lilka/tig/domain/services/tig-checkpoint.service';
import { TigGitGatewayService } from '@/server/lilka/tig/domain/services/tig-git-gateway.service';

const dirs: string[] = [];
const git = (cwd: string, ...args: string[]) => {
  const result = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('TigGitGateway real Git integration', () => {
  it('creates and pushes only normal Git refs with an explicit destination', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-tig-gateway-'));
    dirs.push(root);
    const cwd = join(root, 'work');
    const remote = join(root, 'remote.git');
    git(root, 'init', '--bare', remote);
    git(root, 'init', '-b', 'main', cwd);
    git(cwd, 'config', 'user.name', 'Test');
    git(cwd, 'config', 'user.email', 'test@example.com');
    git(cwd, 'remote', 'add', 'origin', remote);
    writeFileSync(join(cwd, 'file.txt'), 'initial\n');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-m', 'initial');

    const checkpointRows: any[] = [];
    const checkpointRepo = {
      create: (value: any) => value,
      save: async (value: any) => {
        const saved = { id: `cp-${checkpointRows.length + 1}`, ...value };
        checkpointRows.push(saved);
        return saved;
      },
      findOneBy: async ({ id }: any) => checkpointRows.find((row) => row.id === id) ?? null,
    };
    const checkpoints = new TigCheckpointService(checkpointRepo as never, { update: async () => undefined } as never);
    const operationRows: any[] = [];
    const operations = {
      create: (v: any) => v,
      save: async (v: any) => {
        const saved = { id: v.id ?? `op-${operationRows.length + 1}`, ...v };
        operationRows.push(saved);
        return saved;
      },
    };
    const scope = { id: 'scope-1' };
    const session = {
      id: 'session-1',
      rootId: 'root-1',
      rootMemberId: 'member-1',
      scopeId: scope.id,
      repositoryId: 'repo-1',
      workspacePath: cwd,
      baseCheckpointId: 'base-1',
      currentCheckpointId: null,
    };
    const sessions = {
      findOneBy: async () => session,
      findOneByOrFail: async () => session,
      update: async (_id: string, patch: any) => Object.assign(session, patch),
    };
    const grants = new GitMutationGrantService();
    const gateway = new TigGitGatewayService(
      operations as never,
      { findOneBy: async () => scope } as never,
      sessions as never,
      { update: async () => undefined } as never,
      { count: async () => 0 } as never,
      grants,
      checkpoints,
      { integrate: async () => ({ integrated: true }) } as never,
    );
    const grant = grants.issue({ turnId: 'turn-1', scopeId: scope.id, userInstruction: 'Faça commit e push.' });

    writeFileSync(join(cwd, 'file.txt'), 'changed\n');
    git(cwd, 'add', '.');
    await gateway.execute({
      grant,
      operation: 'commit',
      args: ['commit', '-m', 'change'],
      cwd,
      repositoryId: 'repo-1',
      execute: async () => git(cwd, 'commit', '-m', 'change'),
    });
    await gateway.execute({
      grant,
      operation: 'push',
      args: ['push', 'origin', 'HEAD:feature/tig'],
      cwd,
      repositoryId: 'repo-1',
      execute: async () => git(cwd, 'push', 'origin', 'HEAD:feature/tig'),
    });

    expect(git(remote, 'show-ref', '--verify', 'refs/heads/feature/tig')).toBeTruthy();
    expect(git(cwd, 'for-each-ref', '--format=%(refname)', 'refs/tig').split('\n').filter(Boolean).length).toBeGreaterThan(0);
    expect(git(remote, 'for-each-ref', '--format=%(refname)', 'refs/tig')).toBe('');
    expect(operationRows.at(-1)?.refspec).toBe('HEAD:feature/tig');
    const destructiveGrant = grants.issue({ turnId: 'turn-2', scopeId: scope.id, userInstruction: 'Faça reset --hard para HEAD.' });
    await gateway.execute({
      grant: destructiveGrant,
      operation: 'reset',
      args: ['reset', '--hard', 'HEAD'],
      cwd,
      repositoryId: 'repo-1',
      execute: async () => git(cwd, 'reset', '--hard', 'HEAD'),
    });
    expect(operationRows.at(-1)?.status).toBe('succeeded');
    expect(operationRows.at(-1)?.preCheckpointId).toBeTruthy();
    expect(operationRows.at(-1)?.postCheckpointId).toBeTruthy();
    await expect(gateway.execute({ grant, operation: 'push', args: ['push', 'origin'], cwd, repositoryId: 'repo-1', execute: async () => '' })).rejects.toThrow(
      /explícitos/i,
    );
  });
});
