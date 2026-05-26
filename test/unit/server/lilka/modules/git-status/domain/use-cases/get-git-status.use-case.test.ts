import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PinoLogger } from 'nestjs-pino';
import { GitServiceContract } from '@/server/lilka/git-status/domain/contracts/git-service.contract';
import { GetGitStatusUseCase } from '@/server/lilka/git-status/domain/use-cases/get-git-status.use-case';
import { GitServiceAdapter } from '@/server/lilka/git-status/outbound/adapters/git-service.adapter';
import { GitStatusPorcelainParser } from '@/server/lilka/git-status/outbound/helpers/git.helper';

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
      {
        path: 'src/app.ts',
        originalPath: undefined,
        indexStatus: ' ',
        workStatus: 'M',
        staged: false,
        unstaged: true,
        ignored: false,
      },
      {
        path: 'scratch.txt',
        originalPath: undefined,
        indexStatus: '?',
        workStatus: '?',
        staged: false,
        unstaged: true,
        ignored: false,
      },
      {
        path: 'removed.ts',
        originalPath: undefined,
        indexStatus: ' ',
        workStatus: 'D',
        staged: false,
        unstaged: true,
        ignored: false,
      },
      {
        path: 'src/new.ts',
        originalPath: 'src/old.ts',
        indexStatus: 'R',
        workStatus: ' ',
        staged: true,
        unstaged: false,
        ignored: false,
      },
      {
        path: 'dist/',
        originalPath: undefined,
        indexStatus: '!',
        workStatus: '!',
        staged: false,
        unstaged: false,
        ignored: true,
      },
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

  it('uses Git ignore semantics for wildcard, directory, double-star, dotfile, and negated patterns', async () => {
    const repoPath = mkdtempSync(join(tmpdir(), 'lilka-git-status-'));
    try {
      execFileSync('git', ['init'], { cwd: repoPath });
      writeFileSync(
        join(repoPath, '.gitignore'),
        ['node_modules/', 'dist/*', '!dist/', '!dist/keep.js', 'coverage/', '.env*', '*.log', '!important.log', 'build/**/*.map', '.DS_Store', ''].join('\n'),
      );
      mkdirSync(join(repoPath, 'node_modules/pkg'), { recursive: true });
      mkdirSync(join(repoPath, 'dist'), { recursive: true });
      mkdirSync(join(repoPath, 'coverage'), { recursive: true });
      mkdirSync(join(repoPath, 'build/client'), { recursive: true });
      mkdirSync(join(repoPath, 'build/server/chunk'), { recursive: true });
      mkdirSync(join(repoPath, 'src'), { recursive: true });
      writeFileSync(join(repoPath, 'node_modules/pkg/index.js'), '');
      writeFileSync(join(repoPath, 'dist/index.js'), '');
      writeFileSync(join(repoPath, 'dist/keep.js'), '');
      writeFileSync(join(repoPath, 'coverage/lcov.info'), '');
      writeFileSync(join(repoPath, '.env.local'), '');
      writeFileSync(join(repoPath, 'debug.log'), '');
      writeFileSync(join(repoPath, 'important.log'), '');
      writeFileSync(join(repoPath, 'build/client/index.js.map'), '');
      writeFileSync(join(repoPath, 'build/server/chunk/app.js.map'), '');
      writeFileSync(join(repoPath, 'build/client/index.js'), '');
      writeFileSync(join(repoPath, '.DS_Store'), '');
      writeFileSync(join(repoPath, 'src/index.ts'), '');

      const logger = { info: () => undefined, error: () => undefined } as unknown as PinoLogger;
      const adapter = new GitServiceAdapter(logger);
      const result = await new GetGitStatusUseCase(logger, adapter).execute({ cwd: join(repoPath, 'src') });

      expect(result.root).toBe(repoPath);
      expect(result.ignoredPaths).toContain('node_modules/');
      expect(result.ignoredPaths).toContain('dist/index.js');
      expect(result.ignoredPaths).toContain('coverage/');
      expect(result.ignoredPaths).toContain('.env.local');
      expect(result.ignoredPaths).toContain('debug.log');
      expect(result.ignoredPaths).toContain('build/client/index.js.map');
      expect(result.ignoredPaths).toContain('build/server/chunk/app.js.map');
      expect(result.ignoredPaths).toContain('.DS_Store');
      expect(result.ignoredPaths).not.toContain('dist/keep.js');
      expect(result.ignoredPaths).not.toContain('important.log');
      expect(result.ignoredPaths).not.toContain('build/client/index.js');
      expect(result.ignoredPaths).not.toContain('src/index.ts');
    } finally {
      rmSync(repoPath, { recursive: true, force: true });
    }
  }, 10000);

  it('expands home-directory workspace aliases while preserving the alias root returned to the UI', async () => {
    const repoPath = mkdtempSync(join(homedir(), 'lilka-git-status-home-'));
    const aliasedRepoPath = `~/${repoPath.slice(homedir().length + 1)}`;
    try {
      execFileSync('git', ['init'], { cwd: repoPath });
      writeFileSync(join(repoPath, '.gitignore'), ['node_modules/', '.env*', '*.log', ''].join('\n'));
      mkdirSync(join(repoPath, 'node_modules/pkg'), { recursive: true });
      mkdirSync(join(repoPath, 'src'), { recursive: true });
      writeFileSync(join(repoPath, 'node_modules/pkg/index.js'), '');
      writeFileSync(join(repoPath, '.env.local'), '');
      writeFileSync(join(repoPath, 'debug.log'), '');
      writeFileSync(join(repoPath, 'src/index.ts'), '');
      execFileSync('git', ['add', '.gitignore', 'src/index.ts'], { cwd: repoPath });
      execFileSync('git', ['commit', '-m', 'initial'], {
        cwd: repoPath,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 'Codex',
          GIT_AUTHOR_EMAIL: 'codex@example.com',
          GIT_COMMITTER_NAME: 'Codex',
          GIT_COMMITTER_EMAIL: 'codex@example.com',
        },
      });
      writeFileSync(join(repoPath, 'src/index.ts'), 'changed');
      writeFileSync(join(repoPath, 'src/new-file.ts'), '');

      const logger = { info: () => undefined, error: () => undefined } as unknown as PinoLogger;
      const adapter = new GitServiceAdapter(logger);
      const result = await new GetGitStatusUseCase(logger, adapter).execute({ cwd: `${aliasedRepoPath}/src` });

      expect(result.root).toBe(aliasedRepoPath);
      expect(result.ignoredPaths).toContain('node_modules/');
      expect(result.ignoredPaths).toContain('.env.local');
      expect(result.ignoredPaths).toContain('debug.log');
      expect(result.entries).toContainEqual(
        expect.objectContaining({
          path: 'src/index.ts',
          workStatus: 'M',
        }),
      );
      expect(result.entries).toContainEqual(
        expect.objectContaining({
          path: 'src/new-file.ts',
          indexStatus: '?',
          workStatus: '?',
        }),
      );
    } finally {
      rmSync(repoPath, { recursive: true, force: true });
    }
  }, 10000);
});
