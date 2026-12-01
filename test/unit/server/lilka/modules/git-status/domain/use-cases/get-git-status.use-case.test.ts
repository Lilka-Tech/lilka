import { describe, expect, it, mock } from 'bun:test';
import { GitServiceContract } from '@/server/lilka/projects/git-status/domain/contracts/git-service.contract';
import type { GitStatusEntity } from '@/server/lilka/projects/git-status/domain/entities/git-status.entity';
import { GetGitStatusUseCase } from '@/server/lilka/projects/git-status/domain/use-cases/get-git-status.use-case';
import { GitStatusPorcelainParser } from '@/server/lilka/projects/git-status/outbound/helpers/git.helper';
import type { UUID } from '@/server/shared/types/uuid';

const createLogger = () => ({ info: mock(() => {}), error: mock(() => {}), debug: mock(() => {}) }) as any;

describe('GitStatusPorcelainParser', () => {
  it('marks ignored porcelain entries without treating them as staged or unstaged', () => {
    const entries = GitStatusPorcelainParser.parse('!! dist/\n M src/app.ts\n?? scratch.txt\n');

    expect(entries[0]).toEqual({
      path: 'dist/',
      originalPath: undefined,
      indexStatus: '!',
      workStatus: '!',
      staged: false,
      unstaged: false,
      ignored: true,
    });
    expect(entries[1]?.ignored).toBe(false);
    expect(entries[2]?.ignored).toBe(false);
  });

  it('parses null-terminated modified, untracked, deleted, renamed, and ignored entries', () => {
    const entries = GitStatusPorcelainParser.parse([' M src/app.ts', '?? scratch.txt', ' D removed.ts', 'R  src/new.ts', 'src/old.ts', '!! dist/'].join('\0'));

    expect(entries).toEqual([
      { path: 'src/app.ts', originalPath: undefined, indexStatus: ' ', workStatus: 'M', staged: false, unstaged: true, ignored: false },
      { path: 'scratch.txt', originalPath: undefined, indexStatus: '?', workStatus: '?', staged: false, unstaged: true, ignored: false },
      { path: 'removed.ts', originalPath: undefined, indexStatus: ' ', workStatus: 'D', staged: false, unstaged: true, ignored: false },
      { path: 'src/new.ts', originalPath: 'src/old.ts', indexStatus: 'R', workStatus: ' ', staged: true, unstaged: false, ignored: false },
      { path: 'dist/', originalPath: undefined, indexStatus: '!', workStatus: '!', staged: false, unstaged: false, ignored: true },
    ]);
  });

  it('keeps renamed destination and original path from line-delimited porcelain', () => {
    const entries = GitStatusPorcelainParser.parse('R  src/old name.ts -> src/new name.ts\n');

    expect(entries[0]).toEqual({
      path: 'src/new name.ts',
      originalPath: 'src/old name.ts',
      indexStatus: 'R',
      workStatus: ' ',
      staged: true,
      unstaged: false,
      ignored: false,
    });
  });
});

describe('GetGitStatusUseCase', () => {
  it('delegates to GitServiceContract and returns the result', async () => {
    const expected: GitStatusEntity = {
      id: '00000000-0000-0000-0000-000000000701' as UUID,
      cwd: '/repo/src',
      entries: [{ path: 'src/app.ts', originalPath: undefined, indexStatus: ' ', workStatus: 'M', staged: false, unstaged: true, ignored: false }],
      branch: 'main',
      detached: false,
      root: '/repo',
      ignoredPaths: ['node_modules/', '.env.local'],
    };

    const gitService = { getGitStatus: mock(() => Promise.resolve(expected)) } as unknown as GitServiceContract;
    const useCase = new GetGitStatusUseCase(createLogger(), gitService);

    const result = await useCase.execute({ cwd: '/repo/src' });

    expect(result).toEqual(expected);
    expect(gitService.getGitStatus).toHaveBeenCalledWith('/repo/src');
  });
});
