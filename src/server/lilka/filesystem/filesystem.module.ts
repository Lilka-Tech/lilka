import { Module } from '@nestjs/common';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { FilesystemServiceContract } from './domain/contracts/filesystem-service.contract';
import { FileValidationService } from './domain/services/file-validation.service';
import { CreateDirectoryUseCase } from './domain/use-cases/create-directory.use-case';
import { DeleteDirectoryUseCase } from './domain/use-cases/delete-directory.use-case';
import { DeleteFileUseCase } from './domain/use-cases/delete-file.use-case';
import { GetFileStatUseCase } from './domain/use-cases/get-file-stat.use-case';
import { ListDirectoryUseCase } from './domain/use-cases/list-directory.use-case';
import { MoveFileUseCase } from './domain/use-cases/move-file.use-case';
import { ReadFileUseCase } from './domain/use-cases/read-file.use-case';
import { ReadFileBinaryUseCase } from './domain/use-cases/read-file-binary.use-case';
import { SearchFilesUseCase } from './domain/use-cases/search-files.use-case';
import { WriteFileUseCase } from './domain/use-cases/write-file.use-case';
import { FilesystemRouter } from './inbound/routers/filesystem.router';
import { EventPublisherAdapter } from './outbound/adapters/event-publisher.adapter';
import { FilesystemAdapter } from './outbound/adapters/filesystem.adapter';

@Module({
  imports: [],
  providers: [
    FilesystemRouter,
    FileValidationService,
    FilesystemAdapter,
    ListDirectoryUseCase,
    ReadFileUseCase,
    ReadFileBinaryUseCase,
    GetFileStatUseCase,
    WriteFileUseCase,
    DeleteFileUseCase,
    DeleteDirectoryUseCase,
    CreateDirectoryUseCase,
    MoveFileUseCase,
    SearchFilesUseCase,
    {
      provide: FilesystemServiceContract,
      useClass: FilesystemAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
  ],
  exports: [
    FilesystemServiceContract,
    FileValidationService,
    ListDirectoryUseCase,
    ReadFileUseCase,
    ReadFileBinaryUseCase,
    GetFileStatUseCase,
    WriteFileUseCase,
    DeleteFileUseCase,
    DeleteDirectoryUseCase,
    CreateDirectoryUseCase,
    MoveFileUseCase,
    SearchFilesUseCase,
  ],
})
export class FilesystemModule {}
