import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

describe('FileValidationService', () => {
  let workspaceRoot: string;
  let service: FileValidationService;

  beforeEach(async () => {
    workspaceRoot = await mkdtemp(join(tmpdir(), 'lilka-fs-'));
    service = new FileValidationService(createPinoLoggerMock() as any);
  });

  afterEach(async () => {
    await rm(workspaceRoot, { recursive: true, force: true });
  });

  test('allows reads for existing paths', async () => {
    const filePath = join(workspaceRoot, 'readable.txt');
    await writeFile(filePath, 'ok', 'utf-8');

    await expect(service.validatePath(filePath)).resolves.toBe(await realpath(filePath));
  });

  test('rejects missing paths', async () => {
    await expect(service.validatePath(join(workspaceRoot, 'missing.txt'))).rejects.toThrow('Invalid path');
  });

  test('validates new writable targets through the canonical parent path', async () => {
    const nestedDir = join(workspaceRoot, 'nested');
    await mkdir(nestedDir);

    await expect(service.validateWritablePath(join(nestedDir, 'created.txt'))).resolves.toBe(join(await realpath(nestedDir), 'created.txt'));
  });

  test('allows child paths whose names start with dots', async () => {
    await expect(service.validateWritablePath(join(workspaceRoot, '..config'))).resolves.toBe(join(await realpath(workspaceRoot), '..config'));
  });

  test('rejects deleting protected directories', () => {
    expect(() => service.assertCanDeleteDirectory(process.cwd())).toThrow('Refusing to delete protected directory');
  });
});
