import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import * as fs from 'node:fs/promises';
import { DiffParserService } from '@/server/lilka/conversation-changes/domain/services/diff-parser.service';
import { ProjectPathDiffService } from '@/server/lilka/change-scopes/domain/services/project-path-diff.service';
import { TextDiffService } from '@/server/lilka/change-scopes/domain/services/text-diff.service';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as never;

describe('ProjectPathDiffService', () => {
  let execFileSpy: ReturnType<typeof spyOn>;
  let readFileSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    execFileSpy = spyOn(ExecHelper, 'execFile');
    readFileSpy = spyOn(fs, 'readFile');
    readFileSpy.mockImplementation(async (path: string) => {
      const normalized = String(path).replace(/\\/g, '/');
      if (normalized === '/repo/test.c') {
        return 'integrated content';
      }
      throw new Error(`missing ${path}`);
    });
  });

  afterEach(() => {
    execFileSpy.mockRestore();
    readFileSpy.mockRestore();
  });

  function createService() {
    const git = {
      canonicalRepositoryPath: async () => '/repo',
    };
    const diffParser = new DiffParserService(mockLogger);
    const textDiff = new TextDiffService();
    return new ProjectPathDiffService(git as never, diffParser, textDiff);
  }

  it('prefers working-tree diff against HEAD', async () => {
    execFileSpy.mockImplementation(async (_cmd, args) => {
      if (args[0] === 'ls-files') {
        return { exitCode: 0, stdout: 'test.c\n', stderr: '', signal: null };
      }
      if (args[0] === 'diff' && args.includes('HEAD') && !args.includes('--cached')) {
        return {
          exitCode: 0,
          stdout: [
            'diff --git a/test.c b/test.c',
            'index 1111111..2222222 100644',
            '--- a/test.c',
            '+++ b/test.c',
            '@@ -1 +1 @@',
            '-old',
            '+new',
          ].join('\n'),
          stderr: '',
          signal: null,
        };
      }
      return { exitCode: 0, stdout: '', stderr: '', signal: null };
    });

    const result = await createService().query({
      absolutePath: '/repo/test.c',
      normalizedPath: 'test.c',
    });

    expect(result.source).toBe('working-tree');
    expect(result.repositoryRelativePath).toBe('test.c');
    expect(result.changes[0]?.path).toBe('test.c');
    expect(result.changes[0]?.hunks.some((hunk) => hunk.lines.some((line) => line.content === 'new'))).toBe(true);
  });

  it('falls back to staged diff when working tree is clean', async () => {
    execFileSpy.mockImplementation(async (_cmd, args) => {
      if (args[0] === 'ls-files') {
        return { exitCode: 0, stdout: 'test.c\n', stderr: '', signal: null };
      }
      if (args[0] === 'diff' && args.includes('--cached')) {
        return {
          exitCode: 0,
          stdout: [
            'diff --git a/test.c b/test.c',
            'index 1111111..2222222 100644',
            '--- a/test.c',
            '+++ b/test.c',
            '@@ -1 +1 @@',
            '-repo',
            '+staged',
          ].join('\n'),
          stderr: '',
          signal: null,
        };
      }
      return { exitCode: 0, stdout: '', stderr: '', signal: null };
    });

    const result = await createService().query({
      absolutePath: '/repo/test.c',
      normalizedPath: 'test.c',
    });

    expect(result.source).toBe('index');
    expect(result.changes[0]?.hunks.some((hunk) => hunk.lines.some((line) => line.content === 'staged'))).toBe(true);
  });

  it('returns baseline add hunks when git has no diff for a clean tracked file', async () => {
    execFileSpy.mockImplementation(async (_cmd, args) => {
      if (args[0] === 'ls-files') {
        return { exitCode: 0, stdout: 'test.c\n', stderr: '', signal: null };
      }
      return { exitCode: 0, stdout: '', stderr: '', signal: null };
    });
    const result = await createService().query({
      absolutePath: '/repo/test.c',
      normalizedPath: 'test.c',
    });

    expect(result.source).toBe('baseline');
    expect(result.changes[0]?.status).toBe('modified');
    expect(result.changes[0]?.hunks.some((hunk) => hunk.lines.some((line) => line.content === 'integrated content'))).toBe(true);
  });

  it('resolves integrated repository files via git root and normalized path', async () => {
    const result = await createService().readRepositoryFile({
      absolutePath: '/wrong/project/test.c',
      normalizedPath: 'test.c',
    });

    expect(result.absolutePath).toBe('/repo/test.c');
    expect(result.content).toBe('integrated content');
  });
});
