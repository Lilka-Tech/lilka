import { PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { DiffFilesUseCase } from '../../domain/use-cases/diff-files.use-case';
import { GetFileStatUseCase } from '../../domain/use-cases/get-file-stat.use-case';
import { ListDirectoryUseCase } from '../../domain/use-cases/list-directory.use-case';
import { ReadFileBinaryUseCase } from '../../domain/use-cases/read-file-binary.use-case';
import { ReadFileUseCase } from '../../domain/use-cases/read-file.use-case';
import { SearchFilesUseCase } from '../../domain/use-cases/search-files.use-case';
import {
  DiffFilesInput,
  DiffFilesSchema,
  FilesystemListResponseSchema,
  FilesystemResponseSchema,
  GetFileStatInput,
  GetFileStatSchema,
  ListDirectoryInput,
  ListDirectorySchema,
  ReadFileInput,
  ReadFileSchema,
  SearchFilesInput,
  SearchFilesSchema,
} from '../dtos/filesystem.dto';

@Router()
export class FilesystemRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly listDirectoryUseCase: ListDirectoryUseCase,
    private readonly readFileUseCase: ReadFileUseCase,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
    private readonly searchFilesUseCase: SearchFilesUseCase,
    private readonly diffFilesUseCase: DiffFilesUseCase,
  ) {}

  @Query({
    input: ListDirectorySchema,
    output: FilesystemListResponseSchema,
  })
  async listDirectory(@Input() data: ListDirectoryInput) {
    this.logger.info(`Listing directory ${data.path}`);
    return this.listDirectoryUseCase.execute(data.path);
  }

  @Query({
    input: ReadFileSchema,
    output: FilesystemResponseSchema,
  })
  async readFile(@Input() data: ReadFileInput) {
    this.logger.info(`Reading file ${data.path}`);
    return this.readFileUseCase.execute(data.path);
  }

  @Query({
    input: ReadFileSchema,
    output: FilesystemResponseSchema,
  })
  async readFileBinary(@Input() data: ReadFileInput) {
    this.logger.info(`Reading binary file ${data.path}`);
    return this.readFileBinaryUseCase.execute(data.path);
  }

  @Query({
    input: GetFileStatSchema,
    output: FilesystemResponseSchema,
  })
  async getFileStat(@Input() data: GetFileStatInput) {
    this.logger.info(`Getting file stat for ${data.path}`);
    return this.getFileStatUseCase.execute(data.path);
  }

  @Query({
    input: SearchFilesSchema,
    output: FilesystemListResponseSchema,
  })
  async searchFiles(@Input() data: SearchFilesInput) {
    this.logger.info(`Searching files in ${data.path} with query ${data.query}`);
    return this.searchFilesUseCase.execute(data.path, data.query);
  }

  @Query({
    input: DiffFilesSchema,
    output: FilesystemResponseSchema,
  })
  async diffFiles(@Input() data: DiffFilesInput) {
    this.logger.info(`Diffing files ${data.pathA} and ${data.pathB}`);
    return this.diffFilesUseCase.execute(data);
  }
}
