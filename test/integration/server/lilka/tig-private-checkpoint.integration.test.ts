import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TigCheckpointSource } from '@/server/lilka/tig/domain/enums/tig.enum';
import { TigCheckpointService } from '@/server/lilka/tig/domain/services/tig-checkpoint.service';

const directories: string[] = [];
const run = (cwd: string, args: string[]) => {
  const result = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
};

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('TIG private checkpoint', () => {
  it('captures the complete tree without changing HEAD, index, normal branches or visible log', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'lilka-tig-test-'));
    directories.push(cwd);
    run(cwd, ['init', '-b', 'main']);
    run(cwd, ['config', 'user.name', 'Test']);
    run(cwd, ['config', 'user.email', 'test@example.com']);
    writeFileSync(join(cwd, 'tracked.txt'), 'before\n');
    run(cwd, ['add', 'tracked.txt']);
    run(cwd, ['commit', '-m', 'initial']);
    writeFileSync(join(cwd, 'tracked.txt'), 'after\n');
    writeFileSync(join(cwd, 'untracked.txt'), 'new\n');

    const headBefore = run(cwd, ['rev-parse', 'HEAD']);
    const indexBefore = readFileSync(join(cwd, '.git', 'index'));
    const branchesBefore = run(cwd, ['for-each-ref', '--format=%(refname):%(objectname)', 'refs/heads']);
    const logBefore = run(cwd, ['log', '--format=%H']);
    const saved: Array<Record<string, unknown>> = [];
    const checkpoints = {
      create: (value: Record<string, unknown>) => value,
      save: async (value: Record<string, unknown>) => {
        const entity = { id: `checkpoint-${saved.length + 1}`, ...value };
        saved.push(entity);
        return entity;
      },
      findOneBy: async () => null,
    };
    const scopes = { update: async () => undefined };
    const service = new TigCheckpointService(checkpoints as never, scopes as never);
    const checkpoint = await service.capture({
      cwd, rootId: 'root-1', rootMemberId: 'member-1', repositoryId: 'repo-1', source: TigCheckpointSource.ROOT,
    });

    expect(run(cwd, ['rev-parse', 'HEAD'])).toBe(headBefore);
    expect(readFileSync(join(cwd, '.git', 'index')).equals(indexBefore)).toBe(true);
    expect(run(cwd, ['for-each-ref', '--format=%(refname):%(objectname)', 'refs/heads'])).toBe(branchesBefore);
    expect(run(cwd, ['log', '--format=%H'])).toBe(logBefore);
    expect(checkpoint.privateRef).toStartWith('refs/tig/roots/root-1/');
    expect(run(cwd, ['show', `${checkpoint.checkpointCommitSha}:tracked.txt`])).toBe('after');
    expect(run(cwd, ['show', `${checkpoint.checkpointCommitSha}:untracked.txt`])).toBe('new');
  });
});
