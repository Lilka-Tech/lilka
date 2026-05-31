import { cp, mkdir, opendir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { type FilesystemRestoreFailure, type FilesystemRestoreResult, LocalFilesystemContract } from '../../domain/contracts/local-filesystem.contract';
import { LocalFilesystemMapper } from '../mappers/local-filesystem.mapper';

@Injectable()
export class LocalFilesystemAdapter implements LocalFilesystemContract {
  constructor(
    @InjectPinoLogger(LocalFilesystemAdapter.name)
    private readonly logger: PinoLogger,
    private readonly fileValidation: FileValidationService,
    private readonly mapper: LocalFilesystemMapper,
  ) {}

  async listDirectory(dirPath: string): Promise<FilesystemSnapshotEntity[]> {
    this.logger.info(`Listing directory ${dirPath}`);

    const validatedPath = await this.fileValidation.validatePath(dirPath);
    const [dir, dirError] = await ResultHelper.execute(() => opendir(validatedPath));

    if (dirError) {
      this.handleFilesystemError(`open directory ${dirPath}`, dirError);
    }

    const entries: FilesystemSnapshotEntity[] = [];

    for await (const entry of dir) {
      const fullPath = join(validatedPath, entry.name);
      const [stats, error] = await ResultHelper.execute(() => stat(fullPath));

      if (error) {
        this.logger.warn(`Failed to stat entry ${fullPath}: ${error.message}`);
        continue;
      }

      entries.push(this.mapper.toEntity(fullPath, stats));
    }

    this.logger.info(`Directory ${validatedPath} listed with ${entries.length} entries`);
    return entries;
  }

  async readFile(filePath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Reading file ${filePath}`);

    const validatedPath = await this.fileValidation.validatePath(filePath);
    const [content, readError] = await ResultHelper.execute(() => readFile(validatedPath, 'utf-8'));

    if (readError) {
      this.handleFilesystemError(`read file ${filePath}`, readError);
    }

    const entity = await this.getPopulatedEntity(validatedPath, content);
    this.logger.info(`File ${validatedPath} read successfully`);
    return entity;
  }

  async readFileBinary(filePath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Reading binary file ${filePath}`);

    const validatedPath = await this.fileValidation.validatePath(filePath);
    const [buffer, readError] = await ResultHelper.execute(() => readFile(validatedPath));

    if (readError) {
      this.handleFilesystemError(`read binary file ${filePath}`, readError);
    }

    const entity = await this.getPopulatedEntity(validatedPath, buffer);
    this.logger.info(`Binary file ${validatedPath} read successfully`);
    return entity;
  }

  async readRawFile(filePath: string): Promise<Buffer> {
    this.logger.info(`Reading raw file ${filePath}`);

    const validatedPath = await this.fileValidation.validatePath(filePath);
    const [buffer, error] = await ResultHelper.execute(() => readFile(validatedPath));

    if (error) {
      this.handleFilesystemError(`read raw file ${filePath}`, error);
    }

    this.logger.info(`Raw file ${validatedPath} read successfully`);
    return buffer;
  }

  async getFileStat(filePath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Getting file stat for ${filePath}`);

    const validatedPath = await this.fileValidation.validatePath(filePath);
    const entity = await this.getPopulatedEntity(validatedPath);

    this.logger.info(`File stat for ${validatedPath} loaded`);
    return entity;
  }

  async writeFile(filePath: string, content: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Writing file ${filePath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(filePath);
      await this.ensureDirectoryExists(dirname(validatedPath));
      await writeFile(validatedPath, content, 'utf-8');
      return this.getPopulatedEntity(validatedPath, content);
    });

    if (error) {
      this.handleFilesystemError(`write file ${filePath}`, error);
    }

    this.logger.info(`File ${filePath} written successfully`);
    return entity;
  }

  async writeRawFile(filePath: string, content: Buffer): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Writing raw file ${filePath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(filePath);
      await this.ensureDirectoryExists(dirname(validatedPath));
      await writeFile(validatedPath, content);
      return this.getPopulatedEntity(validatedPath, content);
    });

    if (error) {
      this.handleFilesystemError(`write raw file ${filePath}`, error);
    }

    this.logger.info(`Raw file ${filePath} written successfully`);
    return entity;
  }

  async deleteFile(filePath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Deleting file ${filePath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(filePath);
      const entityBeforeDeletion = await this.getPopulatedEntity(validatedPath);

      if (entityBeforeDeletion.isDirectory) {
        throw new BadRequestException('Cannot delete directories with deleteFile. Use deleteDirectory instead.');
      }

      await rm(validatedPath);

      entityBeforeDeletion.success = true;
      return entityBeforeDeletion;
    });

    if (error) {
      this.handleFilesystemError('delete file', error);
    }

    this.logger.info(`File ${filePath} deleted successfully`);
    return entity;
  }

  async deleteDirectory(dirPath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Deleting directory ${dirPath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(dirPath);
      const entityBeforeDeletion = await this.getPopulatedEntity(validatedPath);

      if (!entityBeforeDeletion.isDirectory) {
        throw new BadRequestException('Cannot delete files with deleteDirectory. Use deleteFile instead.');
      }

      const resolvedRealPath = await realpath(validatedPath);
      this.fileValidation.assertCanDeleteDirectory(validatedPath);
      this.fileValidation.assertCanDeleteDirectory(resolvedRealPath);
      await rm(validatedPath, { recursive: true, force: true });

      entityBeforeDeletion.success = true;
      return entityBeforeDeletion;
    });

    if (error) {
      this.handleFilesystemError('delete directory', error);
    }

    this.logger.info(`Directory ${dirPath} deleted successfully`);
    return entity;
  }

  async createDirectory(dirPath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Creating directory ${dirPath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(dirPath);
      await mkdir(validatedPath, { recursive: true });

      const result = await this.getPopulatedEntity(validatedPath);
      result.success = true;
      return result;
    });

    if (error) {
      this.handleFilesystemError('create directory', error);
    }

    this.logger.info(`Directory ${dirPath} created successfully`);
    return entity;
  }

  async movePath(sourcePath: string, destinationPath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Moving path from ${sourcePath} to ${destinationPath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedSource = await this.fileValidation.validatePath(sourcePath);
      const validatedDestination = await this.fileValidation.validateWritablePath(destinationPath);

      await this.ensureDirectoryExists(dirname(validatedDestination));
      await rename(validatedSource, validatedDestination);

      const result = await this.getPopulatedEntity(validatedDestination);
      result.success = true;
      return result;
    });

    if (error) {
      this.handleFilesystemError('move path', error);
    }

    this.logger.info(`Path moved from ${sourcePath} to ${destinationPath} successfully`);
    return entity;
  }

  async copyPath(sourcePath: string, destinationPath: string): Promise<FilesystemSnapshotEntity> {
    this.logger.info(`Copying path from ${sourcePath} to ${destinationPath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedSource = await this.fileValidation.validatePath(sourcePath);
      const validatedDestination = await this.fileValidation.validateWritablePath(destinationPath);

      await this.ensureDirectoryExists(dirname(validatedDestination));
      await cp(validatedSource, validatedDestination, {
        recursive: true,
        errorOnExist: true,
        force: false,
      });

      const result = await this.getPopulatedEntity(validatedDestination);
      result.success = true;
      return result;
    });

    if (error) {
      this.handleFilesystemError('copy path', error);
    }

    this.logger.info(`Path copied from ${sourcePath} to ${destinationPath} successfully`);
    return entity;
  }

  async restore(snapshots: FilesystemSnapshotEntity[]): Promise<FilesystemRestoreResult> {
    this.logger.info({ count: snapshots.length }, 'Restoring filesystem state from snapshots');

    const restoredPaths: string[] = [];
    const failures: FilesystemRestoreFailure[] = [];

    for (const snapshot of snapshots) {
      const [_, error] = await ResultHelper.execute(() => this.restoreSnapshot(snapshot));

      if (error) {
        failures.push({
          path: snapshot.path ?? '',
          message: this.getErrorMessage(error),
        });
        continue;
      }

      restoredPaths.push(snapshot.path);
    }

    const failedCount = failures.length;
    const restoredCount = restoredPaths.length;
    const status = failedCount === 0 ? 'success' : restoredCount === 0 ? 'failed' : 'partial';
    const result: FilesystemRestoreResult = {
      operation: 'restore',
      status,
      success: status === 'success',
      path: snapshots[0]?.path ?? '',
      size: snapshots.length,
      existedBefore: true,
      isDirectory: snapshots.some((snapshot) => snapshot.isDirectory),
      totalCount: snapshots.length,
      restoredCount,
      failedCount,
      restoredPaths,
      failures,
    };

    this.logger.info({ count: snapshots.length, status, restoredCount, failedCount }, 'Filesystem state restore completed from snapshots');
    return result;
  }

  private async restoreSnapshot(snapshot: FilesystemSnapshotEntity): Promise<void> {
    if (!snapshot.path) {
      throw new BadRequestException('Snapshot path is required');
    }

    const validatedPath = await this.fileValidation.validateWritablePath(snapshot.path);

    if (snapshot.isDirectory) {
      if (snapshot.existedBefore) {
        await mkdir(validatedPath, { recursive: true });
      } else {
        await this.removeIfPresent(validatedPath, { recursive: true });
      }
      return;
    }

    if (snapshot.content !== null && snapshot.content !== undefined) {
      await this.ensureDirectoryExists(dirname(validatedPath));
      await writeFile(validatedPath, snapshot.content, 'utf-8');
    } else if (!snapshot.existedBefore) {
      await this.removeIfPresent(validatedPath);
    }
  }

  private async removeIfPresent(path: string, options: { recursive?: boolean } = {}): Promise<void> {
    const [_, error] = await ResultHelper.execute(() => rm(path, { recursive: options.recursive, force: false }));
    if (!error) return;
    if (this.isErrnoException(error) && error.code === 'ENOENT') return;
    throw error;
  }

  private async getPopulatedEntity(path: string, content?: Buffer | string): Promise<FilesystemSnapshotEntity> {
    const [stats, error] = await ResultHelper.execute(() => stat(path));
    if (error) {
      this.handleFilesystemError(`get entity metadata for ${path}`, error);
    }
    return this.mapper.toEntity(path, stats, content);
  }

  private async ensureDirectoryExists(dirPath: string): Promise<void> {
    const [_, error] = await ResultHelper.execute(() => mkdir(dirPath, { recursive: true }));
    if (error) {
      this.handleFilesystemError(`ensure directory exists ${dirPath}`, error);
    }
  }

  private handleFilesystemError(operation: string, error: unknown): never {
    if (!this.isErrnoException(error)) {
      this.logger.error(`Filesystem ${operation} failed: ${error}`);
      throw error instanceof HttpException ? error : new InternalServerErrorException(`Filesystem ${operation} failed: ${error}`);
    }

    this.logger.error(`Filesystem ${operation} failed: ${error.message}`);

    switch (error.code) {
      case 'ENOENT':
        throw new NotFoundException(error.message);
      case 'EACCES':
      case 'EPERM':
        throw new ForbiddenException(error.message);
      case 'EEXIST':
        throw new ConflictException(error.message);
      case 'EISDIR':
      case 'ENOTDIR':
        throw new BadRequestException(error.message);
      default:
        throw new InternalServerErrorException(`Filesystem ${operation} failed`);
    }
  }

  private isErrnoException(error: unknown): error is NodeJS.ErrnoException {
    return error instanceof Error && typeof (error as NodeJS.ErrnoException).code === 'string';
  }

  private getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
