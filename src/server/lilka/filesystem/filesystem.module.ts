import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileSearchContract } from './domain/contracts/file-search.contract';
import { LocalFilesystemContract } from './domain/contracts/local-filesystem.contract';
import { FilesystemSnapshotEntity } from './domain/entities/filesystem-snapshot.entity';
import { FilesystemSnapshotRepository } from './domain/repositories/filesystem-snapshot.repository';
import { FileValidationService } from './domain/services/file-validation.service';
import { DiffFilesUseCase } from './domain/use-cases/diff-files.use-case';
import { GetFileStatUseCase } from './domain/use-cases/get-file-stat.use-case';
import { ListDirectoryUseCase } from './domain/use-cases/list-directory.use-case';
import { ReadFileUseCase } from './domain/use-cases/read-file.use-case';
import { ReadFileBinaryUseCase } from './domain/use-cases/read-file-binary.use-case';
import { SearchFilesUseCase } from './domain/use-cases/search-files.use-case';
import { GrepFileSearchAdapter } from './outbound/adapters/grep-file-search.adapter';
import { LocalFilesystemAdapter } from './outbound/adapters/local-filesystem.adapter';
import { FileSearchMapper } from './outbound/mappers/file-search.mapper';
import { LocalFilesystemMapper } from './outbound/mappers/local-filesystem.mapper';
import { FilesystemRouter } from './inbound/routers/filesystem.router';

@Module({
  imports: [TypeOrmModule.forFeature([FilesystemSnapshotEntity])],
  providers: [
    FilesystemRouter,
    FileValidationService,
    FilesystemSnapshotRepository,
    LocalFilesystemMapper,
    FileSearchMapper,
    ListDirectoryUseCase,
    ReadFileUseCase,
    ReadFileBinaryUseCase,
    GetFileStatUseCase,
    DiffFilesUseCase,
    SearchFilesUseCase,
    {
      provide: LocalFilesystemContract,
      useClass: LocalFilesystemAdapter,
    },
    {
      provide: FileSearchContract,
      useClass: GrepFileSearchAdapter,
    },
  ],
  exports: [
    FileValidationService,
    FilesystemSnapshotRepository,
    LocalFilesystemContract,
    ListDirectoryUseCase,
    ReadFileUseCase,
    ReadFileBinaryUseCase,
    GetFileStatUseCase,
    DiffFilesUseCase,
    SearchFilesUseCase,
  ],
})
export class FilesystemModule {}
