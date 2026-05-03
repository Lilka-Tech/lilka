import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { CreateDirectoryUseCase } from '@/server/lilka/filesystem/domain/use-cases/create-directory.use-case';
import { GetFileStatUseCase } from '@/server/lilka/filesystem/domain/use-cases/get-file-stat.use-case';
import { ListDirectoryUseCase } from '@/server/lilka/filesystem/domain/use-cases/list-directory.use-case';
import { MoveFileUseCase } from '@/server/lilka/filesystem/domain/use-cases/move-file.use-case';
import { ReadFileBinaryUseCase } from '@/server/lilka/filesystem/domain/use-cases/read-file-binary.use-case';
import { FilesystemContract } from '../../domain/contracts/filesystem.contract';
import type { FileMeta } from '../../domain/dtos/cowork.dto';

@Injectable()
export class FilesystemAdapter implements FilesystemContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly listDirectoryUseCase: ListDirectoryUseCase,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
    private readonly createDirectoryUseCase: CreateDirectoryUseCase,
    private readonly moveFileUseCase: MoveFileUseCase,
  ) {}

  async listDirectory(dirPath: string): Promise<FileMeta[]> {
    this.logger.info({ dirPath }, 'cowork.listDirectory');
    const [entries, error] = await this.listDirectoryUseCase.execute(dirPath);
    if (error) throw error;
    if (!entries) throw new Error('ListDirectoryUseCase returned no entries');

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
    const [result, error] = await this.readFileBinaryUseCase.execute(filePath);
    if (error) throw error;
    if (!result) throw new Error('ReadFileBinaryUseCase returned no file content');

    return Buffer.from(result.base64, 'base64');
  }

  async stat(filePath: string): Promise<{ size: number; mtime: string; isDirectory: boolean }> {
    this.logger.info({ filePath }, 'cowork.stat');
    const [stat, error] = await this.getFileStatUseCase.execute(filePath);
    if (error) throw error;
    if (!stat) throw new Error('GetFileStatUseCase returned no stat');

    return { size: stat.size, mtime: stat.modified, isDirectory: stat.isDirectory };
  }

  async ensureDirectory(dirPath: string): Promise<void> {
    this.logger.info({ dirPath }, 'cowork.ensureDirectory');
    const [stat, error] = await this.getFileStatUseCase.execute(dirPath);

    if (!error && stat?.isDirectory) return;

    await this.createDirectoryUseCase.execute(dirPath);
  }

  async moveFile(source: string, destination: string): Promise<void> {
    this.logger.info({ source, destination }, 'cowork.moveFile');
    await this.moveFileUseCase.execute(source, destination);
  }
}
