import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SyncPushNotifierContract } from '../memories/domain/contracts/sync-push-notifier.contract';
import { ProjectEntity } from './domain/entities/project.entity';
import { ProjectRepository } from './domain/repositories/project.repository';
import { SyncPushNotifierAdapter } from './outbound/adapters/sync-push-notifier.adapter';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([ProjectEntity])],
  providers: [ProjectRepository, { provide: SyncPushNotifierContract, useClass: SyncPushNotifierAdapter }],
  exports: [SyncPushNotifierContract],
})
export class ProjectSyncNotifierModule {}
