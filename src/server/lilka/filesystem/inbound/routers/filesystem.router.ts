import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { FilesystemService } from '../../domain/services/filesystem.service';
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

@Router({ alias: 'filesystemRouter' })
export class FilesystemRouter {
  constructor(@Inject(FilesystemService) private readonly filesystemService: FilesystemService) {}

  @Query({
    input: ListDirectoryInput,
    output: ListDirectoryOutput,
  })
  listDirectory(@Input() path: string) {
    return this.filesystemService.listDirectory(path);
  }

  @Query({
    input: ReadFileInput,
    output: ReadFileOutput,
  })
  readFile(@Input() path: string) {
    return this.filesystemService.readFile(path);
  }

  @Query({
    input: ReadFileBinaryInput,
    output: ReadFileBinaryOutput,
  })
  readFileBinary(@Input() path: string) {
    return this.filesystemService.readFileBinary(path);
  }

  @Query({
    input: FileStatInput,
    output: FileStatOutput,
  })
  getFileStat(@Input() path: string) {
    return this.filesystemService.getFileStat(path);
  }

  @Mutation({
    input: WriteFileInput,
    output: WriteFileOutput,
  })
  writeFile(@Input() data: { path: string; content: string }) {
    return this.filesystemService.writeFile(data.path, data.content);
  }

  @Mutation({
    input: DeleteFileInput,
    output: DeleteFileOutput,
  })
  deleteFile(@Input() path: string) {
    return this.filesystemService.deleteFile(path);
  }

  @Mutation({
    input: MoveFileInput,
    output: MoveFileOutput,
  })
  moveFile(@Input() data: { source: string; destination: string }) {
    return this.filesystemService.moveFile(data.source, data.destination);
  }

  @Query({
    input: SearchFilesInput,
    output: SearchFilesOutput,
  })
  searchFiles(@Input() input: { path: string; query: string }) {
    return this.filesystemService.searchFiles(input.path, input.query);
  }
}
