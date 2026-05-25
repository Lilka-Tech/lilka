import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SyncWatchContract } from './domain/contracts/sync-watch.contract';
import { FilesystemWatcherEntity } from './domain/entities/filesystem-watcher.entity';
import { FilesystemWatcherRepository } from './domain/repositories/filesystem-watcher.repository';
import { CreateWatcherUseCase } from './domain/use-cases/create-watcher.use-case';
import { DeleteWatcherUseCase } from './domain/use-cases/delete-watcher.use-case';
import { QueryWatcherByIdUseCase } from './domain/use-cases/query-watcher-by-id.use-case';
import { QueryWatchersUseCase } from './domain/use-cases/query-watchers.use-case';
import { SubscribeFolderChangesUseCase } from './domain/use-cases/sync-watch-folder.use-case';
import { UpdateWatcherUseCase } from './domain/use-cases/update-watcher.use-case';
import { FilesystemWatcherRouter } from './inbound/routers/filesystem-watcher.router';
import { ChokidarSyncWatchAdapter } from './outbound/adapters/chokidar-sync-watch.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([FilesystemWatcherEntity])],
  providers: [
    FilesystemWatcherRouter,
    FilesystemWatcherRepository,
    QueryWatchersUseCase,
    QueryWatcherByIdUseCase,
    CreateWatcherUseCase,
    UpdateWatcherUseCase,
    DeleteWatcherUseCase,
    SubscribeFolderChangesUseCase,
    {
      provide: SyncWatchContract,
      useClass: ChokidarSyncWatchAdapter,
    },
  ],
})
export class FilesystemWatcherModule {}
