import { Module } from '@nestjs/common';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { FileHasherContract } from './domain/contracts/file-hasher.contract';
import { FilesystemContract } from './domain/contracts/filesystem.contract';
import { FolderWatchContract } from './domain/contracts/folder-watch.contract';
import { DiffFilesUseCase } from './domain/use-cases/diff-files.use-case';
import { ListFolderEnrichedUseCase } from './domain/use-cases/list-folder-enriched.use-case';
import { SubscribeFolderChangesUseCase } from './domain/use-cases/subscribe-folder-changes.use-case';
import { CoworkFormatter } from './inbound/formatters/cowork.formatter';
import { CoworkRouter } from './inbound/routers/cowork.router';
import { ChokidarFolderWatchAdapter } from './outbound/adapters/chokidar-folder-watch.adapter';
import { FileHasherAdapter } from './outbound/adapters/file-hasher.adapter';
import { FilesystemAdapter } from './outbound/adapters/filesystem.adapter';

@Module({
  imports: [FilesystemModule],
  providers: [
    CoworkRouter,
    CoworkFormatter,
    ListFolderEnrichedUseCase,
    DiffFilesUseCase,
    SubscribeFolderChangesUseCase,
    FilesystemAdapter,
    FileHasherAdapter,
    ChokidarFolderWatchAdapter,
    { provide: FilesystemContract, useClass: FilesystemAdapter },
    { provide: FileHasherContract, useClass: FileHasherAdapter },
    { provide: FolderWatchContract, useClass: ChokidarFolderWatchAdapter },
  ],
})
export class CoworkModule {}
