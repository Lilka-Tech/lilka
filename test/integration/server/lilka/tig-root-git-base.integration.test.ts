import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TigRootStatus } from '@/server/lilka/tig/domain/enums/tig.enum';
import { TigRootService } from '@/server/lilka/tig/domain/services/tig-root.service';

const dirs: string[] = [];
const git = (cwd: string, ...args: string[]) => {
  const result = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
};

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('TIG Root default Git base', () => {
  it('changes the baseline for future work without checking out the repository', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'lilka-tig-root-base-'));
    dirs.push(cwd);
    git(cwd, 'init', '-b', 'main');
    git(cwd, 'config', 'user.name', 'Test');
    git(cwd, 'config', 'user.email', 'test@example.com');
    writeFileSync(join(cwd, 'file.txt'), 'main\n');
    git(cwd, 'add', '.');
    git(cwd, 'commit', '-m', 'main');
    git(cwd, 'switch', '-c', 'release');
    writeFileSync(join(cwd, 'file.txt'), 'release\n');
    git(cwd, 'commit', '-am', 'release');
    git(cwd, 'switch', 'main');

    const root = { id: 'root-1', projectId: 'project-1', status: TigRootStatus.ACTIVE };
    const member = {
      id: 'member-1',
      rootId: root.id,
      repositoryId: 'repo-1',
      repositoryPath: cwd,
      driver: 'git',
      baseBranch: 'main',
      currentCheckpointId: 'checkpoint-main',
    };
    let update: Record<string, unknown> | null = null;
    let checkpointInput: Record<string, unknown> | null = null;
    const service = Object.create(TigRootService.prototype) as TigRootService;
    Object.assign(service, {
      roots: { findOneBy: async () => root },
      members: {
        findOneBy: async () => member,
        update: async (_id: string, patch: Record<string, unknown>) => {
          update = patch;
        },
      },
      checkpoints: {
        createFromTree: async (input: Record<string, unknown>) => {
          checkpointInput = input;
          return { id: 'checkpoint-release' };
        },
      },
    });

    await service.setGitBase(root.id, member.repositoryId, 'release');

    expect(update).toEqual({ baseBranch: 'release', currentCheckpointId: 'checkpoint-release' });
    expect(checkpointInput?.gitHeadSha).toBe(git(cwd, 'rev-parse', 'release'));
    expect(checkpointInput?.treeSha).toBe(git(cwd, 'rev-parse', 'release^{tree}'));
    expect(git(cwd, 'branch', '--show-current')).toBe('main');
  });
});
