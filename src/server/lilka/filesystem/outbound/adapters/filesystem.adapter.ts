import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { FilesystemServiceContract } from '../../domain/contracts/filesystem-service.contract';
import type { DirectoryEntry, FileStat, SearchResult } from '../../domain/types/filesystem.types';
import { DeleteFileUseCase } from '../../domain/use-cases/delete-file.use-case';
import { GetFileStatUseCase } from '../../domain/use-cases/get-file-stat.use-case';
import { ListDirectoryUseCase } from '../../domain/use-cases/list-directory.use-case';
import { MoveFileUseCase } from '../../domain/use-cases/move-file.use-case';
import { ReadFileUseCase } from '../../domain/use-cases/read-file.use-case';
import { ReadFileBinaryUseCase } from '../../domain/use-cases/read-file-binary.use-case';
import { SearchFilesUseCase } from '../../domain/use-cases/search-files.use-case';
import { WriteFileUseCase } from '../../domain/use-cases/write-file.use-case';

@Injectable()
export class FilesystemAdapter extends FilesystemServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly listDirectoryUseCase: ListDirectoryUseCase,
    private readonly readFileUseCase: ReadFileUseCase,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
    private readonly writeFileUseCase: WriteFileUseCase,
    private readonly deleteFileUseCase: DeleteFileUseCase,
    private readonly moveFileUseCase: MoveFileUseCase,
    private readonly searchFilesUseCase: SearchFilesUseCase,
  ) {
    super();
  }

  async listDirectory(dirPath: string): Promise<Result<DirectoryEntry[]>> {
    this.logger.info({ dirPath }, 'Listing directory');
    return ResultHelper.wrap(this.listDirectoryUseCase.execute(dirPath));
  }

  async readFile(filePath: string): Promise<Result<string>> {
    this.logger.info({ filePath }, 'Reading file');
    return ResultHelper.wrap(this.readFileUseCase.execute(filePath));
  }

  async readFileBinary(filePath: string): Promise<Result<{ base64: string; mimeType: string }>> {
    this.logger.info({ filePath }, 'Reading binary file');
    return ResultHelper.wrap(this.readFileBinaryUseCase.execute(filePath));
  }

  async getFileStat(filePath: string): Promise<Result<FileStat>> {
    this.logger.info({ filePath }, 'Getting file stat');
    return ResultHelper.wrap(this.getFileStatUseCase.execute(filePath));
  }

  async writeFile(filePath: string, content: string): Promise<Result<{ success: boolean }>> {
    this.logger.info({ filePath, length: content.length }, 'Writing file');
    return ResultHelper.wrap(this.writeFileUseCase.execute(filePath, content));
  }

  async deleteFile(filePath: string): Promise<Result<{ success: boolean }>> {
    this.logger.info({ filePath }, 'Deleting file');
    return ResultHelper.wrap(this.deleteFileUseCase.execute(filePath));
  }

  async moveFile(sourcePath: string, destinationPath: string): Promise<Result<{ success: boolean }>> {
    this.logger.info({ sourcePath, destinationPath }, 'Moving file');
    return ResultHelper.wrap(this.moveFileUseCase.execute(sourcePath, destinationPath));
  }

  async searchFiles(dirPath: string, query: string): Promise<Result<SearchResult[]>> {
    this.logger.info({ dirPath, query }, 'Searching files');
    return ResultHelper.wrap(this.searchFilesUseCase.execute(dirPath, query));
  }
}
