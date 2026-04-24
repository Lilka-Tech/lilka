import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { UserProfileModule } from '../user-profile/user-profile.module';
import { CoworkUserProfileContract } from './domain/contracts/cowork-user-profile.contract';
import { FileHasherContract } from './domain/contracts/file-hasher.contract';
import { FilesystemContract } from './domain/contracts/filesystem.contract';
import { ScoutClassifierContract } from './domain/contracts/scout-classifier.contract';
import { ScoutCursorEntity } from './domain/entities/scout-cursor.entity';
import { ScoutJobEntity } from './domain/entities/scout-job.entity';
import { ScoutCursorRepository } from './domain/repositories/scout-cursor.repository';
import { ScoutJobRepository } from './domain/repositories/scout-job.repository';
import { ScoutSchedulerService } from './domain/services/scout-scheduler.service';
import { SmartHintService } from './domain/services/smart-hint.service';
import { ApplySuggestionsUseCase } from './domain/use-cases/apply-suggestions.use-case';
import { ClassifyBatchUseCase } from './domain/use-cases/classify-batch.use-case';
import { DiffFilesUseCase } from './domain/use-cases/diff-files.use-case';
import { ListFolderEnrichedUseCase } from './domain/use-cases/list-folder-enriched.use-case';
import { MarkPathSeenUseCase } from './domain/use-cases/mark-path-seen.use-case';
import { QuerySmartFoldersUseCase } from './domain/use-cases/query-smart-folders.use-case';
import { CoworkFormatter } from './inbound/formatters/cowork.formatter';
import { CoworkRouter } from './inbound/routers/cowork.router';
import { CoworkUserProfileAdapter } from './outbound/adapters/cowork-user-profile.adapter';
import { FileHasherAdapter } from './outbound/adapters/file-hasher.adapter';
import { FilesystemAdapter } from './outbound/adapters/filesystem.adapter';
import { ScoutClassifierAdapter } from './outbound/adapters/scout-classifier.adapter';

@Module({
  imports: [FilesystemModule, UserProfileModule, TypeOrmModule.forFeature([ScoutCursorEntity, ScoutJobEntity])],
  providers: [
    CoworkRouter,
    CoworkFormatter,
    SmartHintService,
    ScoutSchedulerService,
    ListFolderEnrichedUseCase,
    ClassifyBatchUseCase,
    DiffFilesUseCase,
    QuerySmartFoldersUseCase,
    ApplySuggestionsUseCase,
    MarkPathSeenUseCase,
    ScoutCursorRepository,
    ScoutJobRepository,
    CoworkUserProfileAdapter,
    FilesystemAdapter,
    ScoutClassifierAdapter,
    FileHasherAdapter,
    { provide: CoworkUserProfileContract, useClass: CoworkUserProfileAdapter },
    { provide: FilesystemContract, useClass: FilesystemAdapter },
    { provide: ScoutClassifierContract, useClass: ScoutClassifierAdapter },
    { provide: FileHasherContract, useClass: FileHasherAdapter },
  ],
})
export class CoworkModule {}
