import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GrepFileSearchAdapter } from '@/server/lilka/filesystem/outbound/adapters/grep-file-search.adapter';
import { FileSearchMapper } from '@/server/lilka/filesystem/outbound/mappers/file-search.mapper';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('GrepFileSearchAdapter', () => {
  let root: string;
  let adapter: GrepFileSearchAdapter;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-grep-adapter-'));
    await mkdir(join(root, '.git'), { recursive: true });
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true });
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(join(root, 'src', 'app.ts'), 'export const alpha = 1;\nexport const beta = 2;\n', 'utf8');
    await writeFile(join(root, '.git', 'HEAD'), 'alpha beta\n', 'utf8');
    await writeFile(join(root, 'node_modules', 'pkg', 'index.js'), 'alpha beta\n', 'utf8');

    const logger = createPinoLoggerMock();
    const validation = new FileValidationService(logger as never);
    adapter = new GrepFileSearchAdapter(logger as never, validation, new FileSearchMapper());
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('supports extended regex alternation and excludes .git and node_modules', async () => {
    const results = await adapter.searchFiles(root, 'alpha|beta', root);

    expect(results).toHaveLength(2);
    expect(results.every((entry) => entry.filePath?.endsWith('src/app.ts'))).toBe(true);
    expect(results.some((entry) => entry.filePath?.includes('.git') || entry.filePath?.includes('node_modules'))).toBe(false);
  });

  it('falls back to grep -rn -I -E --exclude-dir=.git --exclude-dir=node_modules when rg is unavailable', async () => {
    const originalExecFile = ExecHelper.execFile;
    const calls: Array<{ command: string; args: string[] }> = [];
    const spy = spyOn(ExecHelper, 'execFile').mockImplementation(async (command: string, args: string[] = [], options = {}) => {
      calls.push({ command, args });
      if (command === 'rg') {
        const err = new Error('spawn rg ENOENT') as NodeJS.ErrnoException;
        err.code = 'ENOENT';
        throw err;
      }
      return originalExecFile(command, args, options);
    });

    try {
      const results = await adapter.searchFiles(root, 'alpha|beta', root);

      expect(results).toHaveLength(2);
      expect(results.every((entry) => entry.filePath?.endsWith('src/app.ts'))).toBe(true);
      const grepCall = calls.find((entry) => entry.command === 'grep');
      expect(grepCall).toBeDefined();
      expect(grepCall?.args).toContain('-E');
      expect(grepCall?.args).toContain('--exclude-dir=.git');
      expect(grepCall?.args).toContain('--exclude-dir=node_modules');
    } finally {
      spy.mockRestore();
    }
  });
});
