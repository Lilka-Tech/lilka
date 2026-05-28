import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { FilesystemSnapshotEntity, FilesystemSnapshotEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem.entity';
import { FilesystemSnapshotRepository } from '@/server/lilka/filesystem/domain/repositories/filesystem-snapshot.repository';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import { LocalFilesystemAdapter } from '@/server/lilka/filesystem/outbound/adapters/local-filesystem.adapter';
import { SqliteSnapshotVersioningAdapter } from '@/server/lilka/filesystem/outbound/adapters/sqlite-snapshot-versioning.adapter';
import { LocalFilesystemMapper } from '@/server/lilka/filesystem/outbound/mappers/local-filesystem.mapper';

describe('SqliteSnapshotVersioningAdapter', () => {
  let tmpDir: string;
  let dataSource: DataSource;
  let adapter: SqliteSnapshotVersioningAdapter;
  let localFilesystem: LocalFilesystemAdapter;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'lilka-fs-snapshot-'));
    const logger = {
      info: mock(),
      error: mock(),
      warn: mock(),
      debug: mock(),
      trace: mock(),
    } as unknown as PinoLogger;
    dataSource = new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [FilesystemSnapshotEntity, FilesystemSnapshotEntryEntity],
      synchronize: true,
      logging: false,
    });
    await dataSource.initialize();

    const fileValidation = new FileValidationService(logger);
    localFilesystem = new LocalFilesystemAdapter(logger, fileValidation, new LocalFilesystemMapper());
    const repository = new FilesystemSnapshotRepository(dataSource.getRepository(FilesystemSnapshotEntity), logger);
    adapter = new SqliteSnapshotVersioningAdapter(logger, localFilesystem, fileValidation, repository);
  });

  afterEach(async () => {
    await dataSource.destroy();
    await rm(tmpDir, { recursive: true, force: true });
  });

  test('restores previous file content after a write snapshot rollback', async () => {
    const filePath = join(tmpDir, 'file.txt');
    await writeFile(filePath, 'before', 'utf-8');

    const snapshot = await adapter.capture({ operation: 'write_file', path: filePath, snapshot: { enabled: true } });
    await localFilesystem.writeFile(filePath, 'after');
    await adapter.markApplied(snapshot!.id);
    await adapter.rollback(snapshot!.id);

    await expect(readFile(filePath, 'utf-8')).resolves.toBe('before');
  });

  test('removes a created file after rollback when the file did not exist before', async () => {
    const filePath = join(tmpDir, 'created.txt');

    const snapshot = await adapter.capture({ operation: 'write_file', path: filePath, snapshot: { enabled: true } });
    await localFilesystem.writeFile(filePath, 'created');
    await adapter.markApplied(snapshot!.id);
    await adapter.rollback(snapshot!.id);

    await expect(localFilesystem.getFileStat(filePath)).rejects.toThrow();
  });

  test('restores a deleted directory tree from captured entries', async () => {
    const filePath = join(tmpDir, 'folder', 'nested.txt');
    await localFilesystem.writeFile(filePath, 'nested');

    const snapshot = await adapter.capture({ operation: 'delete_directory', path: join(tmpDir, 'folder'), snapshot: { enabled: true } });
    await localFilesystem.deleteDirectory(join(tmpDir, 'folder'));
    await adapter.markApplied(snapshot!.id);
    await adapter.rollback(snapshot!.id);

    await expect(readFile(filePath, 'utf-8')).resolves.toBe('nested');
  });

  test('does not run rollback twice for an already rolled back snapshot', async () => {
    const filePath = join(tmpDir, 'file.txt');
    await writeFile(filePath, 'before', 'utf-8');

    const snapshot = await adapter.capture({ operation: 'write_file', path: filePath, snapshot: { enabled: true } });
    await localFilesystem.writeFile(filePath, 'after');
    await adapter.markApplied(snapshot!.id);

    const first = await adapter.rollback(snapshot!.id);
    const second = await adapter.rollback(snapshot!.id);

    expect(first.status).toBe('rolled_back');
    expect(second.status).toBe('rolled_back');
    await expect(readFile(filePath, 'utf-8')).resolves.toBe('before');
  });
});
