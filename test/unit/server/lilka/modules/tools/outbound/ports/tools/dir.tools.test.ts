import { describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DirToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/dir.tools';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('DirToolsProvider', () => {
  const validator = new FileValidationService(createPinoLoggerMock() as any);
  const provider = new DirToolsProvider(validator);
  const tools = provider.build();

  it('has dir_create tool', () => {
    expect(tools.dir_create).toBeDefined();
    expect(tools.dir_create.name).toBe('dir_create');
  });

  it('has correct parameter schema for dir_create', () => {
    const schema = tools.dir_create.parametersSchema;
    expect(schema.required).toContain('path');
  });

  describe('find_project_folders', () => {
    const openDirFdCount = (): number => {
      try {
        // Count open directory descriptors owned by this process.
        return require('node:fs').readdirSync('/dev/fd').length;
      } catch {
        return -1;
      }
    };

    it('skips node_modules and does not leak directory file descriptors across repeated calls', async () => {
      const workspace = await mkdtemp(join(tmpdir(), 'lilka-find-folders-'));
      try {
        // A tree with the target folder plus a large node_modules subtree that must be skipped.
        await mkdir(join(workspace, 'src', 'components'), { recursive: true });
        for (let index = 0; index < 40; index += 1) {
          await mkdir(join(workspace, 'node_modules', `pkg-${index}`, 'dist'), { recursive: true });
          await writeFile(join(workspace, 'node_modules', `pkg-${index}`, 'index.js'), '// dep');
        }

        const execute = tools.find_project_folders.execute!;
        const first = (await execute({ cwd: workspace, query: 'components' })) as { paths: string[]; visited: number };
        expect(first.paths.some((path) => path.endsWith(join('src', 'components')))).toBe(true);
        // node_modules is never descended into, so its 40 packages are not visited.
        expect(first.paths.some((path) => path.includes('node_modules'))).toBe(false);

        // Repeated calls must not accumulate open directory descriptors.
        const baseline = openDirFdCount();
        for (let index = 0; index < 25; index += 1) {
          await execute({ cwd: workspace, query: 'components' });
        }
        const after = openDirFdCount();
        // Allow tiny variance from the runtime; a leak would add ~1 fd per directory per call.
        expect(after - baseline).toBeLessThan(10);
      } finally {
        await rm(workspace, { recursive: true, force: true });
      }
    });
  });
});
