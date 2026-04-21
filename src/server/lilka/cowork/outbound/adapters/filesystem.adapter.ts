import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { CreateDirectoryUseCase } from '@/server/lilka/filesystem/domain/use-cases/create-directory.use-case';
import { GetFileStatUseCase } from '@/server/lilka/filesystem/domain/use-cases/get-file-stat.use-case';
import { ListDirectoryUseCase } from '@/server/lilka/filesystem/domain/use-cases/list-directory.use-case';
import { MoveFileUseCase } from '@/server/lilka/filesystem/domain/use-cases/move-file.use-case';
import { ReadFileBinaryUseCase } from '@/server/lilka/filesystem/domain/use-cases/read-file-binary.use-case';
import { FilesystemContract } from '../../domain/contracts/filesystem.contract';
import type { FileMeta } from '../../domain/types/cowork.types';

@Injectable()
export class FilesystemAdapter extends FilesystemContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly listDirectoryUseCase: ListDirectoryUseCase,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
    private readonly createDirectoryUseCase: CreateDirectoryUseCase,
    private readonly moveFileUseCase: MoveFileUseCase,
  ) {
    super();
  }

  async listDirectory(dirPath: string): Promise<FileMeta[]> {
    this.logger.info({ dirPath }, 'cowork.listDirectory');
    const entries = await this.listDirectoryUseCase.execute(dirPath);
    return entries.map((entry) => ({
      path: join(dirPath, entry.name),
      name: entry.name,
      isDirectory: entry.isDirectory,
      size: entry.size,
      mtime: entry.mtime,
    }));
  }

  async readFile(filePath: string): Promise<Buffer> {
    this.logger.info({ filePath }, 'cowork.readFile');
    const result = await this.readFileBinaryUseCase.execute(filePath);
    return Buffer.from(result.base64, 'base64');
  }

  async stat(filePath: string): Promise<{ size: number; mtime: string; isDirectory: boolean }> {
    this.logger.info({ filePath }, 'cowork.stat');
    const stat = await this.getFileStatUseCase.execute(filePath);
    return { size: stat.size, mtime: stat.modified, isDirectory: stat.isDirectory };
  }

  async ensureDirectory(dirPath: string): Promise<void> {
    this.logger.info({ dirPath }, 'cowork.ensureDirectory');
    try {
      const stat = await this.getFileStatUseCase.execute(dirPath);
      if (stat.isDirectory) return;
    } catch {
      // does not exist yet — fall through to create
    }
    await this.createDirectoryUseCase.execute(dirPath);
  }

  async moveFile(source: string, destination: string): Promise<void> {
    this.logger.info({ source, destination }, 'cowork.moveFile');
    await this.moveFileUseCase.execute(source, destination);
  }
}
