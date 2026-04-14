import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { FilesystemServiceContract } from '../../domain/contracts/filesystem-service.contract';
import {
  type DirectoryEntry,
  type FileStat,
  FilesystemService,
  type SearchResult,
} from '../../domain/services/filesystem.service';

@Injectable()
export class FilesystemAdapter extends FilesystemServiceContract {
  private readonly logger = new Logger(FilesystemAdapter.name);

  constructor(private readonly filesystemService: FilesystemService) {
    super();
  }

  async listDirectory(dirPath: string): Promise<Result<DirectoryEntry[]>> {
    this.logger.log(`Listing directory: ${dirPath} via adapter`);
    return ResultHelper.wrap(this.filesystemService.listDirectory(dirPath));
  }

  async readFile(filePath: string): Promise<Result<string>> {
    this.logger.log(`Reading file: ${filePath} via adapter`);
    return ResultHelper.wrap(this.filesystemService.readFile(filePath));
  }

  async readFileBinary(filePath: string): Promise<Result<{ base64: string; mimeType: string }>> {
    this.logger.log(`Reading binary file: ${filePath} via adapter`);
    return ResultHelper.wrap(this.filesystemService.readFileBinary(filePath));
  }

  async getFileStat(filePath: string): Promise<Result<FileStat>> {
    this.logger.log(`Stat file: ${filePath} via adapter`);
    return ResultHelper.wrap(this.filesystemService.getFileStat(filePath));
  }

  async writeFile(filePath: string, content: string): Promise<Result<{ success: boolean }>> {
    this.logger.log(`Writing file: ${filePath} via adapter`);
    return ResultHelper.wrap(this.filesystemService.writeFile(filePath, content));
  }

  async deleteFile(filePath: string): Promise<Result<{ success: boolean }>> {
    this.logger.log(`Deleting file: ${filePath} via adapter`);
    return ResultHelper.wrap(this.filesystemService.deleteFile(filePath));
  }

  async moveFile(
    sourcePath: string,
    destinationPath: string,
  ): Promise<Result<{ success: boolean }>> {
    this.logger.log(`Moving file from ${sourcePath} to ${destinationPath} via adapter`);
    return ResultHelper.wrap(this.filesystemService.moveFile(sourcePath, destinationPath));
  }

  async searchFiles(dirPath: string, query: string): Promise<Result<SearchResult[]>> {
    this.logger.log(`Searching files in ${dirPath} via adapter`);
    return ResultHelper.wrap(this.filesystemService.searchFiles(dirPath, query));
  }
}
