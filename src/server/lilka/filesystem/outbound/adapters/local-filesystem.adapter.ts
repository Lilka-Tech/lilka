import { cp, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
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
import { FilesystemDirectoryEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-directory-entry.entity';
import { FilesystemEntryEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-entry.entity';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { LocalFilesystemContract } from '../../domain/contracts/local-filesystem.contract';
import { LocalFilesystemMapper } from '../mappers/local-filesystem.mapper';

@Injectable()
export class LocalFilesystemAdapter implements LocalFilesystemContract {
  constructor(
    @InjectPinoLogger(LocalFilesystemAdapter.name)
    private readonly logger: PinoLogger,
    private readonly fileValidation: FileValidationService,
    private readonly mapper: LocalFilesystemMapper,
  ) {}

  async listDirectory(dirPath: string, projectRoot?: string): Promise<FilesystemDirectoryEntryEntity[]> {
    this.logger.info(`Listing directory ${dirPath}`);

    const validatedPath = await this.fileValidation.validatePath(dirPath, projectRoot);
    // Access the canonical path, but expose children under the path namespace
    // the caller supplied. On macOS `/var` and `/private/var` can describe the
    // same directory; leaking the canonical form makes watcher events and the
    // client tree disagree about the same file.
    const displayedPath = dirPath === '~' || dirPath.startsWith('~/') || dirPath.startsWith('~\\') ? dirPath.replace(/^~(?=$|[/\\])/, homedir()) : dirPath;
    const reportedPath = resolve(displayedPath);
    const [dirents, dirError] = await ResultHelper.execute(() => readdir(validatedPath, { withFileTypes: true }));

    if (dirError) {
      this.handleFilesystemError(`open directory ${dirPath}`, dirError);
    }

    // `Dirent.isDirectory()` comes for free from `readdir` (no extra syscall) and covers the
    // vast majority of entries. Only symlinks need a `stat()` to know what they point to, and
    // those are resolved in parallel instead of sequentially blocking the whole listing.
    const entries = await Promise.all(
      dirents.map(async (dirent) => {
        const fullPath = join(validatedPath, dirent.name);
        const isDirectory = dirent.isSymbolicLink() ? await this.resolveSymlinkIsDirectory(fullPath) : dirent.isDirectory();
        return this.mapper.toDirectoryEntry(join(reportedPath, dirent.name), isDirectory);
      }),
    );

    this.logger.info(`Directory ${validatedPath} listed with ${entries.length} entries`);
    return entries;
  }

  private async resolveSymlinkIsDirectory(fullPath: string): Promise<boolean> {
    const [stats, error] = await ResultHelper.execute(() => stat(fullPath));
    if (error) {
      this.logger.warn(`Failed to stat symlink entry ${fullPath}: ${error.message}`);
      return false;
    }
    return stats.isDirectory();
  }

  async readFile(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Reading file ${filePath}`);

    const validatedPath = await this.fileValidation.validatePath(filePath, projectRoot);
    const [content, readError] = await ResultHelper.execute(() => readFile(validatedPath, 'utf-8'));

    if (readError) {
      this.handleFilesystemError(`read file ${filePath}`, readError);
    }

    const entity = await this.getPopulatedEntity(validatedPath, content);
    this.logger.info(`File ${validatedPath} read successfully`);
    return entity;
  }

  async readFileBinary(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Reading binary file ${filePath}`);

    const validatedPath = await this.fileValidation.validatePath(filePath, projectRoot);
    const [buffer, readError] = await ResultHelper.execute(() => readFile(validatedPath));

    if (readError) {
      this.handleFilesystemError(`read binary file ${filePath}`, readError);
    }

    const entity = await this.getPopulatedEntity(validatedPath, buffer);
    this.logger.info(`Binary file ${validatedPath} read successfully`);
    return entity;
  }

  async readRawFile(filePath: string, projectRoot?: string): Promise<Buffer> {
    this.logger.info(`Reading raw file ${filePath}`);

    const validatedPath = await this.fileValidation.validatePath(filePath, projectRoot);
    const [buffer, error] = await ResultHelper.execute(() => readFile(validatedPath));

    if (error) {
      this.handleFilesystemError(`read raw file ${filePath}`, error);
    }

    this.logger.info(`Raw file ${validatedPath} read successfully`);
    return buffer;
  }

  async getFileStat(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Getting file stat for ${filePath}`);

    const validatedPath = await this.fileValidation.validatePath(filePath, projectRoot);
    const entity = await this.getPopulatedEntity(validatedPath);

    this.logger.info(`File stat for ${validatedPath} loaded`);
    return entity;
  }

  async writeFile(filePath: string, content: string, projectRoot?: string, createOnly = false): Promise<FilesystemEntryEntity> {
    this.logger.info(`Writing file ${filePath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(filePath, projectRoot);
      await this.ensureDirectoryExists(dirname(validatedPath));
      await writeFile(validatedPath, content, { encoding: 'utf-8', flag: createOnly ? 'wx' : 'w' });
      return this.getPopulatedEntity(validatedPath, content);
    });

    if (error) {
      this.handleFilesystemError(`write file ${filePath}`, error);
    }

    this.logger.info(`File ${filePath} written successfully`);
    return entity;
  }

  async writeRawFile(filePath: string, content: Buffer, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Writing raw file ${filePath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(filePath, projectRoot);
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

  async deleteFile(filePath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Deleting file ${filePath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(filePath, projectRoot);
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

  async deleteDirectory(dirPath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Deleting directory ${dirPath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(dirPath, projectRoot);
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

  async createDirectory(dirPath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Creating directory ${dirPath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedPath = await this.fileValidation.validateWritablePath(dirPath, projectRoot);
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

  async movePath(sourcePath: string, destinationPath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Moving path from ${sourcePath} to ${destinationPath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedSource = await this.fileValidation.validateWritablePath(sourcePath, projectRoot);
      const validatedDestination = await this.fileValidation.validateWritablePath(destinationPath, projectRoot);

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

  async copyPath(sourcePath: string, destinationPath: string, projectRoot?: string): Promise<FilesystemEntryEntity> {
    this.logger.info(`Copying path from ${sourcePath} to ${destinationPath}`);

    const [entity, error] = await ResultHelper.execute(async () => {
      const validatedSource = await this.fileValidation.validatePath(sourcePath, projectRoot);
      const validatedDestination = await this.fileValidation.validateWritablePath(destinationPath, projectRoot);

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

  private async getPopulatedEntity(path: string, content?: Buffer | string): Promise<FilesystemEntryEntity> {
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
}
