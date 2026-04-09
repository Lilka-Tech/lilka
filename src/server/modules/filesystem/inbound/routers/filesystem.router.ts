import { Input, Query, Router } from 'nestjs-trpc';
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
  SearchFilesInput,
  SearchFilesOutput,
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

  @Query({
    input: SearchFilesInput,
    output: SearchFilesOutput,
  })
  searchFiles(@Input() input: { path: string; query: string }) {
    return this.filesystemService.searchFiles(input.path, input.query);
  }
}
