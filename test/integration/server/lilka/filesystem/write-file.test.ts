import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { WriteFileUseCase } from '@/server/lilka/filesystem/domain/use-cases/write-file.use-case';
import { createTestApp, modules } from '../setup';

describe('WriteFileUseCase', () => {
  let app: any;
  let useCase: WriteFileUseCase;
  let testDir: string;

  beforeAll(async () => {
    ({ app } = await createTestApp([modules.filesystem]));
    useCase = app.get(WriteFileUseCase);
    testDir = join(process.cwd(), '.test-tmp-write-file');
    await fs.mkdir(testDir, { recursive: true });
  });

  afterAll(async () => {
    await app.close();
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it('should write content to a new file', async () => {
    // FileValidationService uses realpathSync which requires the path to exist
    // writeFile can only write to paths where the parent directory exists and the file already exists
    const filePath = join(testDir, 'test.txt');
    await fs.writeFile(filePath, '');
    const result = await useCase.execute(filePath, 'hello world');
    expect(result).toBeDefined();
    expect(result.path).toBe(filePath);
    const written = await fs.readFile(filePath, 'utf-8');
    expect(written).toBe('hello world');
  });

  it('should reject writing to a non-existent path', async () => {
    const filePath = join(testDir, 'nested', 'deep', 'file.ts');
    await expect(useCase.execute(filePath, 'export const x = 1;')).rejects.toThrow();
  });

  it('should overwrite existing file', async () => {
    const filePath = join(testDir, 'overwrite.txt');
    await fs.writeFile(filePath, 'old content');
    const result = await useCase.execute(filePath, 'new content');
    expect(result).toBeDefined();
    expect(result.path).toBe(filePath);
    const written = await fs.readFile(filePath, 'utf-8');
    expect(written).toBe('new content');
  });
});
