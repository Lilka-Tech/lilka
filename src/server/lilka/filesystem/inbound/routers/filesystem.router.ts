import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  DeleteFileInput,
  FileStatInput,
  ListDirectoryInput,
  MoveFileInput,
  ReadFileBinaryInput,
  ReadFileInput,
  SearchFilesInput,
  WriteFileInput,
} from '../../domain/dtos/filesystem.dto';
import { DeleteFileUseCase } from '../../domain/use-cases/delete-file.use-case';
import { GetFileStatUseCase } from '../../domain/use-cases/get-file-stat.use-case';
import { ListDirectoryUseCase } from '../../domain/use-cases/list-directory.use-case';
import { MoveFileUseCase } from '../../domain/use-cases/move-file.use-case';
import { ReadFileUseCase } from '../../domain/use-cases/read-file.use-case';
import { ReadFileBinaryUseCase } from '../../domain/use-cases/read-file-binary.use-case';
import { SearchFilesUseCase } from '../../domain/use-cases/search-files.use-case';
import { WriteFileUseCase } from '../../domain/use-cases/write-file.use-case';
import { FilesystemResponseDto } from '../response-dtos/filesystem.response-dto';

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
    output: FilesystemResponseDto.ListDirectoryResponse,
  })
  listDirectory(@Input() path: string) {
    return this.listDirectoryUseCase.execute(path);
  }

  @Query({
    input: ReadFileInput,
    output: FilesystemResponseDto.ReadFileResponse,
  })
  readFile(@Input() path: string) {
    return this.readFileUseCase.execute(path);
  }

  @Query({
    input: ReadFileBinaryInput,
    output: FilesystemResponseDto.ReadFileBinaryResponse,
  })
  readFileBinary(@Input() path: string) {
    return this.readFileBinaryUseCase.execute(path);
  }

  @Query({
    input: FileStatInput,
    output: FilesystemResponseDto.FileStatResponse,
  })
  getFileStat(@Input() path: string) {
    return this.getFileStatUseCase.execute(path);
  }

  @Mutation({
    input: WriteFileInput,
    output: FilesystemResponseDto.WriteFileResponse,
  })
  writeFile(@Input() data: { path: string; content: string }) {
    return this.writeFileUseCase.execute(data.path, data.content);
  }

  @Mutation({
    input: DeleteFileInput,
    output: FilesystemResponseDto.DeleteFileResponse,
  })
  deleteFile(@Input() path: string) {
    return this.deleteFileUseCase.execute(path);
  }

  @Mutation({
    input: MoveFileInput,
    output: FilesystemResponseDto.MoveFileResponse,
  })
  moveFile(@Input() data: { source: string; destination: string }) {
    return this.moveFileUseCase.execute(data.source, data.destination);
  }

  @Query({
    input: SearchFilesInput,
    output: FilesystemResponseDto.SearchFilesResponse,
  })
  searchFiles(@Input() input: { path: string; query: string }) {
    return this.searchFilesUseCase.execute(input.path, input.query);
  }
}
