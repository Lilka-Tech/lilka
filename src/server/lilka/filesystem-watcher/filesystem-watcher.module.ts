import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PersistentFolderWatchContract } from './domain/contracts/persistent-folder-watch.contract';
import { PersistentWatchRegistryContract } from './domain/contracts/persistent-watch-registry.contract';
import { SyncWatchContract } from './domain/contracts/sync-watch.contract';
import { FilesystemWatcherEntity } from './domain/entities/filesystem-watcher.entity';
import { FilesystemWatcherRepository } from './domain/repositories/filesystem-watcher.repository';
import { PersistentWatchManagerService } from './domain/services/persistent-watch-manager.service';
import { CreateWatcherUseCase } from './domain/use-cases/create-watcher.use-case';
import { DeleteWatcherUseCase } from './domain/use-cases/delete-watcher.use-case';
import { QueryWatcherByIdUseCase } from './domain/use-cases/query-watcher-by-id.use-case';
import { QueryWatchersUseCase } from './domain/use-cases/query-watchers.use-case';
import { RegisterPersistentWatchUseCase } from './domain/use-cases/register-persistent-watch.use-case';
import { SubscribeFolderChangesUseCase } from './domain/use-cases/sync-watch-folder.use-case';
import { UnregisterPersistentWatchUseCase } from './domain/use-cases/unregister-persistent-watch.use-case';
import { UpdatePersistentWatchUseCase } from './domain/use-cases/update-persistent-watch.use-case';
import { UpdateWatcherUseCase } from './domain/use-cases/update-watcher.use-case';
import { FilesystemWatcherRouter } from './inbound/routers/filesystem-watcher.router';
import { ChokidarPersistentWatchAdapter } from './outbound/adapters/chokidar-persistent-watch.adapter';
import { NodeFsSyncWatchAdapter } from './outbound/adapters/node-fs-sync-watch.adapter';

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
    ChokidarPersistentWatchAdapter,
    PersistentWatchManagerService,
    RegisterPersistentWatchUseCase,
    UpdatePersistentWatchUseCase,
    UnregisterPersistentWatchUseCase,
    {
      provide: SyncWatchContract,
      useClass: NodeFsSyncWatchAdapter,
    },
    {
      provide: PersistentFolderWatchContract,
      useExisting: ChokidarPersistentWatchAdapter,
    },
    {
      provide: PersistentWatchRegistryContract,
      useExisting: PersistentWatchManagerService,
    },
  ],
  exports: [PersistentWatchRegistryContract, SyncWatchContract],
})
export class FilesystemWatcherModule {}
