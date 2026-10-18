import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CopyPathUseCase } from '../../domain/use-cases/copy-path.use-case';
import { CreateDirectoryUseCase } from '../../domain/use-cases/create-directory.use-case';
import { DeleteDirectoryUseCase } from '../../domain/use-cases/delete-directory.use-case';
import { DeleteFileUseCase } from '../../domain/use-cases/delete-file.use-case';
import { DiffFilesUseCase } from '../../domain/use-cases/diff-files.use-case';
import { GetFileStatUseCase } from '../../domain/use-cases/get-file-stat.use-case';
import { ListDirectoryUseCase } from '../../domain/use-cases/list-directory.use-case';
import { MovePathUseCase } from '../../domain/use-cases/move-path.use-case';
import { ReadFileUseCase } from '../../domain/use-cases/read-file.use-case';
import { ReadFileBinaryUseCase } from '../../domain/use-cases/read-file-binary.use-case';
import { SearchFilesUseCase } from '../../domain/use-cases/search-files.use-case';
import { WriteFileUseCase } from '../../domain/use-cases/write-file.use-case';
import { WriteFileBinaryUseCase } from '../../domain/use-cases/write-file-binary.use-case';
import type {
  CopyPathInput,
  CreateDirectoryInput,
  DeleteDirectoryInput,
  DeleteFileInput,
  DiffFilesInput,
  GetFileStatInput,
  ListDirectoryInput,
  MovePathInput,
  ReadFileInput,
  SearchFilesInput,
  WriteFileBinaryInput,
  WriteFileInput,
} from '../dtos/filesystem.dto';
import {
  CopyPathSchema,
  CreateDirectorySchema,
  DeleteDirectorySchema,
  DeleteFileSchema,
  DiffFilesSchema,
  DirectoryListingResponseSchema,
  FilesystemListResponseSchema,
  FilesystemResponseSchema,
  GetFileStatSchema,
  ListDirectorySchema,
  MovePathSchema,
  ReadFileSchema,
  SearchFilesSchema,
  WriteFileBinarySchema,
  WriteFileSchema,
} from '../dtos/filesystem.dto';
import { toFilesystemTrpcError } from './filesystem-error';

@Router()
export class FilesystemRouter {
  constructor(
    private readonly listDirectoryUseCase: ListDirectoryUseCase,
    private readonly readFileUseCase: ReadFileUseCase,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
    private readonly searchFilesUseCase: SearchFilesUseCase,
    private readonly diffFilesUseCase: DiffFilesUseCase,
    private readonly writeFileUseCase: WriteFileUseCase,
    private readonly writeFileBinaryUseCase: WriteFileBinaryUseCase,
    private readonly deleteFileUseCase: DeleteFileUseCase,
    private readonly createDirectoryUseCase: CreateDirectoryUseCase,
    private readonly deleteDirectoryUseCase: DeleteDirectoryUseCase,
    private readonly movePathUseCase: MovePathUseCase,
    private readonly copyPathUseCase: CopyPathUseCase,
  ) {}

  @Query({ input: ListDirectorySchema, output: DirectoryListingResponseSchema })
  async listDirectory(@Input() data: ListDirectoryInput) {
    return this.run(() => this.listDirectoryUseCase.execute(data.path, data.projectRoot));
  }

  @Query({ input: ReadFileSchema, output: FilesystemResponseSchema })
  async readFile(@Input() data: ReadFileInput) {
    return this.run(() => this.readFileUseCase.execute(data.path, data.projectRoot));
  }

  @Query({ input: ReadFileSchema, output: FilesystemResponseSchema })
  async readFileBinary(@Input() data: ReadFileInput) {
    return this.run(() => this.readFileBinaryUseCase.execute(data.path, data.projectRoot));
  }

  @Query({ input: GetFileStatSchema, output: FilesystemResponseSchema })
  async getFileStat(@Input() data: GetFileStatInput) {
    return this.run(() => this.getFileStatUseCase.execute(data.path, data.projectRoot));
  }

  @Query({ input: SearchFilesSchema, output: FilesystemListResponseSchema })
  async searchFiles(@Input() data: SearchFilesInput) {
    return this.run(() => this.searchFilesUseCase.execute(data.path, data.query, data.projectRoot));
  }

  @Query({ input: DiffFilesSchema, output: FilesystemResponseSchema })
  async diffFiles(@Input() data: DiffFilesInput) {
    return this.run(() => this.diffFilesUseCase.execute(data));
  }

  @Mutation({ input: WriteFileSchema })
  async writeFile(@Input() data: WriteFileInput) {
    return this.run(() => this.writeFileUseCase.execute(data.path, data.content, data.projectRoot, data.createOnly));
  }

  @Mutation({ input: WriteFileBinarySchema })
  async writeFileBinary(@Input() data: WriteFileBinaryInput) {
    return this.run(() => this.writeFileBinaryUseCase.execute(data.path, data.base64, data.projectRoot));
  }

  @Mutation({ input: DeleteFileSchema })
  async deleteFile(@Input() data: DeleteFileInput) {
    return this.run(() => this.deleteFileUseCase.execute(data.path, data.projectRoot));
  }

  @Mutation({ input: CreateDirectorySchema })
  async createDirectory(@Input() data: CreateDirectoryInput) {
    return this.run(() => this.createDirectoryUseCase.execute(data.path, data.projectRoot));
  }

  @Mutation({ input: DeleteDirectorySchema })
  async deleteDirectory(@Input() data: DeleteDirectoryInput) {
    return this.run(() => this.deleteDirectoryUseCase.execute(data.path, data.projectRoot));
  }

  @Mutation({ input: MovePathSchema })
  async movePath(@Input() data: MovePathInput) {
    return this.run(() => this.movePathUseCase.execute(data.sourcePath, data.destinationPath, data.projectRoot));
  }

  @Mutation({ input: CopyPathSchema })
  async copyPath(@Input() data: CopyPathInput) {
    return this.run(() => this.copyPathUseCase.execute(data.sourcePath, data.destinationPath, data.projectRoot));
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw toFilesystemTrpcError(error);
    }
  }
}
