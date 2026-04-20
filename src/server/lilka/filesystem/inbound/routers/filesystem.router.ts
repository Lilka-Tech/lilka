import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  CreateDirectoryInput,
  DeleteDirectoryInput,
  DeleteFileInput,
  FileStatInput,
  ListDirectoryInput,
  MoveFileInput,
  ReadFileBinaryInput,
  ReadFileInput,
  SearchFilesInput,
  WriteFileInput,
} from '../../domain/dtos/filesystem.dto';
import { CreateDirectoryUseCase } from '../../domain/use-cases/create-directory.use-case';
import { DeleteDirectoryUseCase } from '../../domain/use-cases/delete-directory.use-case';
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
    private readonly logger: PinoLogger,
    private readonly listDirectoryUseCase: ListDirectoryUseCase,
    private readonly readFileUseCase: ReadFileUseCase,
    private readonly readFileBinaryUseCase: ReadFileBinaryUseCase,
    private readonly getFileStatUseCase: GetFileStatUseCase,
    private readonly writeFileUseCase: WriteFileUseCase,
    private readonly deleteFileUseCase: DeleteFileUseCase,
    private readonly deleteDirectoryUseCase: DeleteDirectoryUseCase,
    private readonly createDirectoryUseCase: CreateDirectoryUseCase,
    private readonly moveFileUseCase: MoveFileUseCase,
    private readonly searchFilesUseCase: SearchFilesUseCase,
  ) {}

  @Query({
    input: ListDirectoryInput,
    output: FilesystemResponseDto.ListDirectoryResponse,
  })
  async listDirectory(@Input() data: { path: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.listDirectoryUseCase.execute(data.path);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: ReadFileInput,
    output: FilesystemResponseDto.ReadFileResponse,
  })
  async readFile(@Input() data: { path: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.readFileUseCase.execute(data.path);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: ReadFileBinaryInput,
    output: FilesystemResponseDto.ReadFileBinaryResponse,
  })
  async readFileBinary(@Input() data: { path: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.readFileBinaryUseCase.execute(data.path);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: FileStatInput,
    output: FilesystemResponseDto.FileStatResponse,
  })
  async getFileStat(@Input() data: { path: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.getFileStatUseCase.execute(data.path);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: WriteFileInput,
    output: FilesystemResponseDto.WriteFileResponse,
  })
  async writeFile(@Input() data: { path: string; content: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.writeFileUseCase.execute(data.path, data.content);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: DeleteFileInput,
    output: FilesystemResponseDto.DeleteFileResponse,
  })
  async deleteFile(@Input() data: { path: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.deleteFileUseCase.execute(data.path);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: DeleteDirectoryInput,
    output: FilesystemResponseDto.DeleteDirectoryResponse,
  })
  async deleteDirectory(@Input() data: { path: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.deleteDirectoryUseCase.execute(data.path);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: CreateDirectoryInput,
    output: FilesystemResponseDto.CreateDirectoryResponse,
  })
  async createDirectory(@Input() data: { path: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.createDirectoryUseCase.execute(data.path);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MoveFileInput,
    output: FilesystemResponseDto.MoveFileResponse,
  })
  async moveFile(@Input() data: { source: string; destination: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.moveFileUseCase.execute(data.source, data.destination);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: SearchFilesInput,
    output: FilesystemResponseDto.SearchFilesResponse,
  })
  async searchFiles(@Input() input: { path: string; query: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.searchFilesUseCase.execute(input.path, input.query);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
