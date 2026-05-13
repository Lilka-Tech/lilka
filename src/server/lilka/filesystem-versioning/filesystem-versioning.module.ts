import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { FilesystemSnapshotStorageContract } from './domain/contracts/filesystem-snapshot-storage.contract';
import { FilesystemVersioningEntity } from './domain/entities/filesystem-versioning.entity';
import { FilesystemVersioningRepository } from './domain/repositories/filesystem-versioning.repository';
import { CreateVersioningUseCase } from './domain/use-cases/create-versioning.use-case';
import { GetRollbackDataUseCase } from './domain/use-cases/get-rollback-data.use-case';
import { MarkAppliedUseCase } from './domain/use-cases/mark-applied.use-case';
import { MarkFailedUseCase } from './domain/use-cases/mark-failed.use-case';
import { MarkRolledBackUseCase } from './domain/use-cases/mark-rolled-back.use-case';
import { QueryFilesystemVersioningByIdUseCase } from './domain/use-cases/query-filesystem-versioning-by-id.use-case';
import { QueryFilesystemVersioningsUseCase } from './domain/use-cases/query-filesystem-versionings.use-case';
import { FilesystemVersioningRouter } from './inbound/routers/filesystem-versioning.router';
import { FilesystemSnapshotStorageAdapter } from './outbound/adapters/filesystem-snapshot-storage.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([FilesystemVersioningEntity]), FilesystemModule],
  providers: [
    FilesystemVersioningRouter,
    FilesystemVersioningRepository,
    CreateVersioningUseCase,
    QueryFilesystemVersioningsUseCase,
    QueryFilesystemVersioningByIdUseCase,
    GetRollbackDataUseCase,
    MarkAppliedUseCase,
    MarkFailedUseCase,
    MarkRolledBackUseCase,
    {
      provide: FilesystemSnapshotStorageContract,
      useClass: FilesystemSnapshotStorageAdapter,
    },
  ],
  exports: [
    CreateVersioningUseCase,
    QueryFilesystemVersioningsUseCase,
    QueryFilesystemVersioningByIdUseCase,
    GetRollbackDataUseCase,
    MarkAppliedUseCase,
    MarkFailedUseCase,
    MarkRolledBackUseCase,
  ],
})
export class FilesystemVersioningModule {}
