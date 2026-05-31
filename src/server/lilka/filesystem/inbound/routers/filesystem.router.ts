import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import type { FilesystemSnapshotEntity } from '../../domain/entities/filesystem-snapshot.entity';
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
import { RestoreFilesystemStateUseCase } from '../../domain/use-cases/restore-filesystem-state.use-case';
import { SearchFilesUseCase } from '../../domain/use-cases/search-files.use-case';
import { WriteFileUseCase } from '../../domain/use-cases/write-file.use-case';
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
  RestoreFilesystemStateInput,
  SearchFilesInput,
  WriteFileInput,
} from '../dtos/filesystem.dto';
import {
  CopyPathSchema,
  CreateDirectorySchema,
  DeleteDirectorySchema,
  DeleteFileSchema,
  DiffFilesSchema,
  FilesystemListResponseSchema,
  FilesystemResponseSchema,
  FilesystemRestoreResponseSchema,
  GetFileStatSchema,
  ListDirectorySchema,
  MovePathSchema,
  ReadFileSchema,
  RestoreFilesystemStateSchema,
  SearchFilesSchema,
  WriteFileSchema,
} from '../dtos/filesystem.dto';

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
    private readonly deleteFileUseCase: DeleteFileUseCase,
    private readonly createDirectoryUseCase: CreateDirectoryUseCase,
    private readonly deleteDirectoryUseCase: DeleteDirectoryUseCase,
    private readonly movePathUseCase: MovePathUseCase,
    private readonly copyPathUseCase: CopyPathUseCase,
    private readonly restoreFilesystemStateUseCase: RestoreFilesystemStateUseCase,
  ) {}

  @Query({ input: ListDirectorySchema, output: FilesystemListResponseSchema })
  async listDirectory(@Input() data: ListDirectoryInput) {
    return this.listDirectoryUseCase.execute(data.path);
  }

  @Query({ input: ReadFileSchema, output: FilesystemResponseSchema })
  async readFile(@Input() data: ReadFileInput) {
    return this.readFileUseCase.execute(data.path);
  }

  @Query({ input: ReadFileSchema, output: FilesystemResponseSchema })
  async readFileBinary(@Input() data: ReadFileInput) {
    return this.readFileBinaryUseCase.execute(data.path);
  }

  @Query({ input: GetFileStatSchema, output: FilesystemResponseSchema })
  async getFileStat(@Input() data: GetFileStatInput) {
    return this.getFileStatUseCase.execute(data.path);
  }

  @Query({ input: SearchFilesSchema, output: FilesystemListResponseSchema })
  async searchFiles(@Input() data: SearchFilesInput) {
    return this.searchFilesUseCase.execute(data.path, data.query);
  }

  @Query({ input: DiffFilesSchema, output: FilesystemResponseSchema })
  async diffFiles(@Input() data: DiffFilesInput) {
    return this.diffFilesUseCase.execute(data);
  }

  @Mutation({ input: WriteFileSchema })
  async writeFile(@Input() data: WriteFileInput) {
    return this.writeFileUseCase.execute(data.path, data.content);
  }

  @Mutation({ input: DeleteFileSchema })
  async deleteFile(@Input() data: DeleteFileInput) {
    return this.deleteFileUseCase.execute(data.path);
  }

  @Mutation({ input: CreateDirectorySchema })
  async createDirectory(@Input() data: CreateDirectoryInput) {
    return this.createDirectoryUseCase.execute(data.path);
  }

  @Mutation({ input: DeleteDirectorySchema })
  async deleteDirectory(@Input() data: DeleteDirectoryInput) {
    return this.deleteDirectoryUseCase.execute(data.path);
  }

  @Mutation({ input: MovePathSchema })
  async movePath(@Input() data: MovePathInput) {
    return this.movePathUseCase.execute(data.sourcePath, data.destinationPath);
  }

  @Mutation({ input: CopyPathSchema })
  async copyPath(@Input() data: CopyPathInput) {
    return this.copyPathUseCase.execute(data.sourcePath, data.destinationPath);
  }

  @Mutation({ input: RestoreFilesystemStateSchema, output: FilesystemRestoreResponseSchema })
  async restoreFilesystemState(@Input() data: RestoreFilesystemStateInput) {
    return this.restoreFilesystemStateUseCase.execute(data.snapshots as unknown as FilesystemSnapshotEntity[]);
  }
}
