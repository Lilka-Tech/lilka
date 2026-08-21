import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DiffParserService } from '@/server/lilka/conversation-changes/domain/services/diff-parser.service';
import { FilesystemWatcherModule } from '@/server/lilka/filesystem-watcher/filesystem-watcher.module';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { WorkspaceLineageEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-lineage.entity';
import { WorkspaceLineagesModule } from '@/server/lilka/workspace-lineages/workspace-lineages.module';
import { ChangeScopeEntity } from './domain/entities/change-scope.entity';
import { ChangeScopeEventEntity } from './domain/entities/change-scope-event.entity';
import { ChangeScopeRepositoryEntity } from './domain/entities/change-scope-repository.entity';
import { ChangeSnapshotEntity } from './domain/entities/change-snapshot.entity';
import { WorkspaceLeaseEntity } from './domain/entities/workspace-lease.entity';
import { ChangeScopeRepository } from './domain/repositories/change-scope.repository';
import { ChangeScopeEventRepository } from './domain/repositories/change-scope-event.repository';
import { ChangeScopeRepositoryRepository } from './domain/repositories/change-scope-repository.repository';
import { ChangeSnapshotRepository } from './domain/repositories/change-snapshot.repository';
import { WorkspaceLeaseRepository } from './domain/repositories/workspace-lease.repository';
import { ChangeScopeService } from './domain/services/change-scope.service';
import { ChangeScopeEventService } from './domain/services/change-scope-event.service';
import { ChangeScopeLiveTrackingService } from './domain/services/change-scope-live-tracking.service';
import { ChangeSnapshotService } from './domain/services/change-snapshot.service';
import { ProjectChangeIndexService } from './domain/services/project-change-index.service';
import { ChangeScopeRouter } from './inbound/routers/change-scope.router';
import { ChangeScopeMigrationSeed } from './outbound/seed/change-scope-migration.seed';
import { ChangeScopeReconciliationSeed } from './outbound/seed/change-scope-reconciliation.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ChangeScopeEntity,
      ChangeScopeRepositoryEntity,
      WorkspaceLeaseEntity,
      ChangeSnapshotEntity,
      ChangeScopeEventEntity,
      TaskEntity,
      AgentEntity,
      WorkspaceLineageEntity,
    ]),
    WorkspaceLineagesModule,
    FilesystemWatcherModule,
  ],
  providers: [
    ChangeScopeRouter,
    ChangeScopeRepository,
    ChangeScopeRepositoryRepository,
    WorkspaceLeaseRepository,
    ChangeSnapshotRepository,
    ChangeScopeEventRepository,
    ChangeScopeEventService,
    ChangeScopeService,
    ChangeScopeLiveTrackingService,
    ChangeSnapshotService,
    ProjectChangeIndexService,
    DiffParserService,
    ChangeScopeMigrationSeed,
    ChangeScopeReconciliationSeed,
  ],
  exports: [
    ChangeScopeService,
    ChangeScopeRepositoryRepository,
    ChangeScopeLiveTrackingService,
    ChangeSnapshotService,
    ProjectChangeIndexService,
    ChangeScopeEventService,
  ],
})
export class ChangeScopesModule {}
