import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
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

  test('does not enforce workspace boundary when projectRoot is omitted', async () => {
    const filePath = join(workspaceRoot, 'readable.txt');
    await writeFile(filePath, 'ok', 'utf-8');

    await expect(service.validatePath(filePath)).resolves.toBe(await realpath(filePath));
  });

  test('rejects paths outside projectRoot when boundary is provided', async () => {
    const filePath = join(workspaceRoot, 'inside.txt');
    await writeFile(filePath, 'ok', 'utf-8');
    const outsidePath = join(tmpdir(), 'outside-boundary.txt');
    await writeFile(outsidePath, 'nope', 'utf-8');

    await expect(service.validatePath(filePath, workspaceRoot)).resolves.toBe(await realpath(filePath));
    await expect(service.validatePath(outsidePath, workspaceRoot)).rejects.toThrow('outside the workspace boundary');

    await rm(outsidePath, { force: true });
  });

  test('rejects symlink escapes outside projectRoot', async () => {
    const outsideDir = await mkdtemp(join(tmpdir(), 'lilka-outside-'));
    const outsideFile = join(outsideDir, 'secret.txt');
    await writeFile(outsideFile, 'secret', 'utf-8');

    const linkPath = join(workspaceRoot, 'escape-link');
    await symlink(outsideFile, linkPath);

    await expect(service.validatePath(linkPath, workspaceRoot)).rejects.toThrow('outside the workspace boundary');

    await rm(outsideDir, { recursive: true, force: true });
  });

  test('allows creating new files inside projectRoot boundary', async () => {
    const newFilePath = join(workspaceRoot, 'new-output.txt');

    await expect(service.validateWritablePath(newFilePath, workspaceRoot)).resolves.toBe(join(await realpath(workspaceRoot), 'new-output.txt'));
  });

  test('rejects deleting protected directories', () => {
    expect(() => service.assertCanDeleteDirectory(process.cwd())).toThrow('Refusing to delete protected directory');
  });
});
