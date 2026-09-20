import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileOpsToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/file-ops.tools';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('FileOpsToolsProvider', () => {
  const validator = new FileValidationService(createPinoLoggerMock() as any);
  const tools = new FileOpsToolsProvider(validator).build();
  let root: string;

  beforeAll(async () => {
    // realpath: on macOS tmpdir() is /var/..., which resolves to /private/var/...
    root = await realpath(await mkdtemp(join(tmpdir(), 'lilka-file-ops-')));
    await mkdir(join(root, 'src', 'tax'), { recursive: true });
    await writeFile(join(root, 'src', 'tax', 'tax.service.ts'), 'export const rate = 0.1;\n');
    await writeFile(join(root, 'src', 'index.ts'), 'export {};\n');
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  // Regression: iterating a Dir with `for await` closes it; an extra close() threw ERR_DIR_CLOSED.
  it('file_search walks nested directories without closing the handle twice', async () => {
    const result = await tools.file_search.execute({ query: 'rate', path: root });
    expect(result).toBe(join(root, 'src', 'tax', 'tax.service.ts'));
  });

  it('file_find matches filenames recursively', async () => {
    const result = await tools.file_find.execute({ pattern: 'tax.service', path: root });
    expect(result).toBe(join(root, 'src', 'tax', 'tax.service.ts'));
  });

  it('has file_delete, file_move, file_copy, file_rename tools', () => {
    expect(tools.file_delete).toBeDefined();
    expect(tools.file_move).toBeDefined();
    expect(tools.file_copy).toBeDefined();
    expect(tools.file_rename).toBeDefined();
    expect(tools.file_search).toBeDefined();
    expect(tools.file_find).toBeDefined();
  });
});
