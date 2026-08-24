import { describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { isUserFacingGitBranch } from '@/server/shared/helpers/git-branch.helper';
import { GitBranchValidationService } from '@/server/lilka/git-status/domain/services/git-branch-validation.service';
import { GitServiceAdapter } from '@/server/lilka/git-status/outbound/adapters/git-service.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd });
}

describe('isUserFacingGitBranch', () => {
  it('excludes Lilka-managed workspace branches', () => {
    expect(isUserFacingGitBranch('main')).toBe(true);
    expect(isUserFacingGitBranch('feature/foo')).toBe(true);
    expect(isUserFacingGitBranch('lilka/conversation-abc12345')).toBe(false);
    expect(isUserFacingGitBranch('lilka/task-deadbeef')).toBe(false);
    expect(isUserFacingGitBranch('lilka/workspace-bundle-1')).toBe(false);
  });
});

describe('GitServiceAdapter repository operations', () => {
  it('lists only user-facing branches', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-git-bar-'));
    try {
      await git(workspace, ['init']);
      await writeFile(join(workspace, 'README.md'), '# test\n');
      await git(workspace, ['add', 'README.md']);
      await git(workspace, ['-c', 'user.name=Test', '-c', 'user.email=test@local', 'commit', '-m', 'init']);
      await git(workspace, ['branch', 'feature/test']);
      await git(workspace, ['branch', 'lilka/conversation-abc12345']);

      const logger = createPinoLoggerMock() as any;
      const adapter = new GitServiceAdapter(logger);
      const branches = await adapter.listLocalBranches(workspace);

      expect(branches.some((branch) => branch.includes('feature/test'))).toBe(true);
      expect(branches.some((branch) => branch.startsWith('lilka/'))).toBe(false);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it('reports hasOrigin false without origin remote and blocks push', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-git-origin-'));
    try {
      await git(workspace, ['init']);
      await writeFile(join(workspace, 'README.md'), '# test\n');
      await git(workspace, ['add', 'README.md']);
      await git(workspace, ['-c', 'user.name=Test', '-c', 'user.email=test@local', 'commit', '-m', 'init']);

      const logger = createPinoLoggerMock() as any;
      const adapter = new GitServiceAdapter(logger);
      const overview = await adapter.getRepositoryOverview(workspace);

      expect(overview.hasOrigin).toBe(false);

      await expect(adapter.pushRepository(workspace)).rejects.toThrow('Nenhum remote origin configurado.');
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it('reports hasOrigin true when origin remote exists', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-git-origin-'));
    try {
      await git(workspace, ['init']);
      await writeFile(join(workspace, 'README.md'), '# test\n');
      await git(workspace, ['add', 'README.md']);
      await git(workspace, ['-c', 'user.name=Test', '-c', 'user.email=test@local', 'commit', '-m', 'init']);
      await git(workspace, ['remote', 'add', 'origin', 'https://example.com/repo.git']);

      const logger = createPinoLoggerMock() as any;
      const adapter = new GitServiceAdapter(logger);
      const overview = await adapter.getRepositoryOverview(workspace);

      expect(overview.hasOrigin).toBe(true);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it('rejects conflicting force push options', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-git-force-conflict-'));
    try {
      await git(workspace, ['init']);
      await writeFile(join(workspace, 'README.md'), '# test\n');
      await git(workspace, ['add', 'README.md']);
      await git(workspace, ['-c', 'user.name=Test', '-c', 'user.email=test@local', 'commit', '-m', 'init']);

      const logger = createPinoLoggerMock() as any;
      const adapter = new GitServiceAdapter(logger);
      await expect(adapter.pushRepository(workspace, undefined, undefined, { force: true, forceWithLease: true })).rejects.toThrow(
        'Escolha apenas um tipo de push forçado.',
      );
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
});

describe('GitBranchValidationService', () => {
  const service = new GitBranchValidationService();

  it('rejects empty commit messages', () => {
    expect(() => service.sanitizeCommitMessage('   ')).toThrow('Informe uma mensagem de commit.');
  });

  it('accepts valid branch names', () => {
    expect(service.sanitizeBranchName('feature/test-1')).toBe('feature/test-1');
  });
});
