import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileReadToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/file-read.tools';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('FileReadToolsProvider', () => {
  const validator = new FileValidationService(createPinoLoggerMock() as any);
  const tools = new FileReadToolsProvider(validator).build();
  let root: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-file-read-'));
    await mkdir(join(root, 'docs'));
    await writeFile(join(root, 'README.md'), '# demo\n');
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  // Regression: iterating a Dir with `for await` closes it; an extra close() threw ERR_DIR_CLOSED.
  it('file_list returns entries instead of a closed-handle error', async () => {
    const result = await tools.file_list.execute({ path: root });
    expect(result).toContain('README.md');
    expect(result).toContain('docs');
    expect(result).not.toContain('Directory handle was closed');
  });

  it('has file_read, file_line_count, file_stat, file_read_range, file_diff, file_list, dir_list tools', () => {
    expect(tools.file_read).toBeDefined();
    expect(tools.file_line_count).toBeDefined();
    expect(tools.file_stat).toBeDefined();
    expect(tools.file_read_range).toBeDefined();
    expect(tools.file_diff).toBeDefined();
    expect(tools.file_list).toBeDefined();
    expect(tools.dir_list).toBeDefined();
  });
});
