import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import { FilesystemService } from '@/server/lilka/filesystem/domain/services/filesystem.service';

describe('FilesystemService.writeFile', () => {
  let service: FilesystemService;
  let testDir: string;

  beforeAll(async () => {
    const noopPublisher = { publish: () => {} };
    const fileValidator = new FileValidationService();
    service = new FilesystemService(noopPublisher, fileValidator);
    testDir = await fs.mkdtemp(join(tmpdir(), 'lilka-fs-test-'));
  });

  afterAll(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it('should write content to a new file', async () => {
    const filePath = join(testDir, 'test.txt');
    const content = 'hello world';
    const result = await service.writeFile(filePath, content);
    expect(result.success).toBe(true);
    const written = await fs.readFile(filePath, 'utf-8');
    expect(written).toBe(content);
  });

  it('should create parent directories if they do not exist', async () => {
    const filePath = join(testDir, 'nested', 'deep', 'file.ts');
    const content = 'export const x = 1;';
    const result = await service.writeFile(filePath, content);
    expect(result.success).toBe(true);
    const written = await fs.readFile(filePath, 'utf-8');
    expect(written).toBe(content);
  });

  it('should overwrite existing file', async () => {
    const filePath = join(testDir, 'overwrite.txt');
    await fs.writeFile(filePath, 'old content');
    const result = await service.writeFile(filePath, 'new content');
    expect(result.success).toBe(true);
    const written = await fs.readFile(filePath, 'utf-8');
    expect(written).toBe('new content');
  });
});
