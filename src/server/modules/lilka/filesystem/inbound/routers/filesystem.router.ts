import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { FilesystemService } from '../../domain/services/filesystem.service';
import {
  FileStatInput,
  FileStatOutput,
  ListDirectoryInput,
  ListDirectoryOutput,
  ReadFileBinaryInput,
  ReadFileBinaryOutput,
  ReadFileInput,
  ReadFileOutput,
  WriteFileInput,
  WriteFileOutput,
} from '../dtos/filesystem.dtos';

@Router()
export class FilesystemRouter {
  constructor(private readonly filesystemService: FilesystemService) {}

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
}
