import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  DeleteFileInput,
  DeleteFileOutput,
  FileStatInput,
  FileStatOutput,
  ListDirectoryInput,
  ListDirectoryOutput,
  MoveFileInput,
  MoveFileOutput,
  ReadFileBinaryInput,
  ReadFileBinaryOutput,
  ReadFileInput,
  ReadFileOutput,
  SearchFilesInput,
  SearchFilesOutput,
  WriteFileInput,
  WriteFileOutput,
} from '../../domain/dtos/filesystem.dto';
import { DeleteFileUseCase } from '../../domain/use-cases/delete-file.use-case';
import { GetFileStatUseCase } from '../../domain/use-cases/get-file-stat.use-case';
import { ListDirectoryUseCase } from '../../domain/use-cases/list-directory.use-case';
import { MoveFileUseCase } from '../../domain/use-cases/move-file.use-case';
import { ReadFileUseCase } from '../../domain/use-cases/read-file.use-case';
import { ReadFileBinaryUseCase } from '../../domain/use-cases/read-file-binary.use-case';
import { SearchFilesUseCase } from '../../domain/use-cases/search-files.use-case';
import { WriteFileUseCase } from '../../domain/use-cases/write-file.use-case';

@Router({ alias: 'filesystemRouter' })
export class FilesystemRouter {
  constructor(
    private readonly listDirectoryUseCase: ListDirectoryUseCase,
    private readonly readFileUseCase: ReadFileUseCase,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
    private readonly writeFileUseCase: WriteFileUseCase,
    private readonly deleteFileUseCase: DeleteFileUseCase,
    private readonly moveFileUseCase: MoveFileUseCase,
    private readonly searchFilesUseCase: SearchFilesUseCase,
  ) {}

  @Query({
    input: ListDirectoryInput,
    output: ListDirectoryOutput,
  })
  listDirectory(@Input() path: string) {
    return this.listDirectoryUseCase.execute(path);
  }

  @Query({
    input: ReadFileInput,
    output: ReadFileOutput,
  })
  readFile(@Input() path: string) {
    return this.readFileUseCase.execute(path);
  }

  @Query({
    input: ReadFileBinaryInput,
    output: ReadFileBinaryOutput,
  })
  readFileBinary(@Input() path: string) {
    return this.readFileBinaryUseCase.execute(path);
  }

  @Query({
    input: FileStatInput,
    output: FileStatOutput,
  })
  getFileStat(@Input() path: string) {
    return this.getFileStatUseCase.execute(path);
  }

  @Mutation({
    input: WriteFileInput,
    output: WriteFileOutput,
  })
  writeFile(@Input() data: { path: string; content: string }) {
    return this.writeFileUseCase.execute(data.path, data.content);
  }

  @Mutation({
    input: DeleteFileInput,
    output: DeleteFileOutput,
  })
  deleteFile(@Input() path: string) {
    return this.deleteFileUseCase.execute(path);
  }

  @Mutation({
    input: MoveFileInput,
    output: MoveFileOutput,
  })
  moveFile(@Input() data: { source: string; destination: string }) {
    return this.moveFileUseCase.execute(data.source, data.destination);
  }

  @Query({
    input: SearchFilesInput,
    output: SearchFilesOutput,
  })
  searchFiles(@Input() input: { path: string; query: string }) {
    return this.searchFilesUseCase.execute(input.path, input.query);
  }
}
