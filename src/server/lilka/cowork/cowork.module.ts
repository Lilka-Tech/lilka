import { Module } from '@nestjs/common';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { FileHasherContract } from './domain/contracts/file-hasher.contract';
import { FilesystemContract } from './domain/contracts/filesystem.contract';
import { ScoutClassifierContract } from './domain/contracts/scout-classifier.contract';
import { SmartHintService } from './domain/services/smart-hint.service';
import { ApplySuggestionsUseCase } from './domain/use-cases/apply-suggestions.use-case';
import { ClassifyBatchUseCase } from './domain/use-cases/classify-batch.use-case';
import { DiffFilesUseCase } from './domain/use-cases/diff-files.use-case';
import { ListFolderEnrichedUseCase } from './domain/use-cases/list-folder-enriched.use-case';
import { QuerySmartFoldersUseCase } from './domain/use-cases/query-smart-folders.use-case';
import { CoworkFormatter } from './inbound/formatters/cowork.formatter';
import { CoworkRouter } from './inbound/routers/cowork.router';
import { FileHasherAdapter } from './outbound/adapters/file-hasher.adapter';
import { FilesystemAdapter } from './outbound/adapters/filesystem.adapter';
import { ScoutClassifierAdapter } from './outbound/adapters/scout-classifier.adapter';

@Module({
  imports: [FilesystemModule],
  providers: [
    CoworkRouter,
    CoworkFormatter,
    SmartHintService,
    ListFolderEnrichedUseCase,
    ClassifyBatchUseCase,
    DiffFilesUseCase,
    QuerySmartFoldersUseCase,
    ApplySuggestionsUseCase,
    FilesystemAdapter,
    ScoutClassifierAdapter,
    FileHasherAdapter,
    { provide: FilesystemContract, useClass: FilesystemAdapter },
    { provide: ScoutClassifierContract, useClass: ScoutClassifierAdapter },
    { provide: FileHasherContract, useClass: FileHasherAdapter },
  ],
})
export class CoworkModule {}
