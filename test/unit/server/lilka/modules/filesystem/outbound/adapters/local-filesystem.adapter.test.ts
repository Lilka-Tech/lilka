import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { LocalFilesystemAdapter } from '@/server/lilka/filesystem/outbound/adapters/local-filesystem.adapter';
import { LocalFilesystemMapper } from '@/server/lilka/filesystem/outbound/mappers/local-filesystem.mapper';

describe('LocalFilesystemAdapter.restore', () => {
  let tempDir: string;
  let adapter: LocalFilesystemAdapter;
  let validatePath: ReturnType<typeof mock>;
  let validateWritablePath: ReturnType<typeof mock>;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'lilka-restore-'));

    const logger = {
      info: mock(),
      error: mock(),
      warn: mock(),
      debug: mock(),
      trace: mock(),
    } as unknown as PinoLogger;

    validatePath = mock(async (path: string) => {
      if (path.includes('invalid')) {
        throw new Error(`Invalid path ${path}`);
      }

      return path;
    });
    validateWritablePath = mock(async (path: string) => {
      if (path.includes('invalid')) {
        throw new Error(`Invalid path ${path}`);
      }

      return path;
    });

    adapter = new LocalFilesystemAdapter(logger, { validatePath, validateWritablePath } as any, new LocalFilesystemMapper());
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  test('reports success when every snapshot is restored', async () => {
    const filePath = join(tempDir, 'complete.txt');
    await writeFile(filePath, 'current', 'utf-8');

    const result = await adapter.restore([
      createSnapshot({
        path: filePath,
        content: 'restored',
        existedBefore: true,
      }),
    ]);

    expect(result.status).toBe('success');
    expect(result.success).toBe(true);
    expect(result.totalCount).toBe(1);
    expect(result.restoredCount).toBe(1);
    expect(result.failedCount).toBe(0);
    expect(result.restoredPaths).toEqual([filePath]);
    expect(result.failures).toEqual([]);
    expect(await readFile(filePath, 'utf-8')).toBe('restored');
  });

  test('reports partial failure details while preserving successful restores', async () => {
    const filePath = join(tempDir, 'partial.txt');
    const invalidPath = join(tempDir, 'invalid.txt');
    await writeFile(filePath, 'current', 'utf-8');

    const result = await adapter.restore([
      createSnapshot({
        path: filePath,
        content: 'restored',
        existedBefore: true,
      }),
      createSnapshot({
        path: invalidPath,
        content: 'ignored',
        existedBefore: true,
      }),
    ]);

    expect(result.status).toBe('partial');
    expect(result.success).toBe(false);
    expect(result.totalCount).toBe(2);
    expect(result.restoredCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.restoredPaths).toEqual([filePath]);
    expect(result.failures).toEqual([{ path: invalidPath, message: `Invalid path ${invalidPath}` }]);
    expect(await readFile(filePath, 'utf-8')).toBe('restored');
  });

  test('reports failed when no snapshot is restored', async () => {
    const invalidPath = join(tempDir, 'invalid.txt');

    const result = await adapter.restore([
      createSnapshot({
        path: invalidPath,
        content: 'ignored',
        existedBefore: true,
      }),
    ]);

    expect(result.status).toBe('failed');
    expect(result.success).toBe(false);
    expect(result.totalCount).toBe(1);
    expect(result.restoredCount).toBe(0);
    expect(result.failedCount).toBe(1);
    expect(result.failures).toEqual([{ path: invalidPath, message: `Invalid path ${invalidPath}` }]);
  });

  test('restores an empty file content instead of treating it as absent', async () => {
    const dirPath = join(tempDir, 'nested');
    const filePath = join(dirPath, 'empty.txt');
    await mkdir(dirPath, { recursive: true });
    await writeFile(filePath, 'current', 'utf-8');

    const result = await adapter.restore([
      createSnapshot({
        path: filePath,
        content: '',
        existedBefore: true,
      }),
    ]);

    expect(result.status).toBe('success');
    expect(await readFile(filePath, 'utf-8')).toBe('');
  });

  test('reports removal failures instead of treating them as successful restores', async () => {
    const dirPath = join(tempDir, 'directory-at-file-path');
    await mkdir(dirPath, { recursive: true });

    const result = await adapter.restore([
      createSnapshot({
        path: dirPath,
        isDirectory: false,
        content: null,
        existedBefore: false,
      }),
    ]);

    expect(result.status).toBe('failed');
    expect(result.success).toBe(false);
    expect(result.restoredCount).toBe(0);
    expect(result.failedCount).toBe(1);
    expect(result.failures[0]?.path).toBe(dirPath);
    expect(result.failures[0]?.message).toContain('rm');
  });
});

function createSnapshot(snapshot: Partial<FilesystemSnapshotEntity>): FilesystemSnapshotEntity {
  return {
    isDirectory: false,
    content: null,
    existedBefore: false,
    ...snapshot,
  } as FilesystemSnapshotEntity;
}
