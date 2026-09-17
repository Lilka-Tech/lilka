import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionTraceEntity } from '@/server/lilka/execution-traces/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/execution-traces/domain/entities/trace-event.entity';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';
import { HarnessCloudBundleService } from '@/server/lilka/harness/application/services/harness-cloud-bundle.service';
import { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/application/services/harness-projection-refresh.service';
import { HarnessReconciliationService } from '@/server/lilka/harness/application/services/harness-reconciliation.service';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { HistoryCaptureCredentialService } from '../memories/domain/services/history-capture-credential.service';
import { ProjectsModule } from '../projects/projects.module';
import { HarnessProjectionStateEntity } from './domain/entities/harness-projection-state.entity';
import { HarnessTrustDecisionEntity } from './domain/entities/harness-trust-decision.entity';
import { HarnessEventJournal } from './domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from './domain/services/harness-filesystem.store';
import { HarnessGitStatusService } from './domain/services/harness-git-status.service';
import { HarnessManifestParser } from './domain/services/harness-manifest-parser.service';
import { HarnessMigrationService } from './domain/services/harness-migration.service';
import { HarnessSecurityService } from './domain/services/harness-security.service';
import { HarnessTrustPolicy } from './domain/services/harness-trust-policy.service';
import { PortableDatabaseHistoryImporter } from './history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from './history/portable-database-history-projector.service';
import { PortableHistoryBundleService } from './history/portable-history-bundle.service';
import { PortableHistoryProjectionService } from './history/portable-history-projection.service';
import { PortableHistorySanitizer } from './history/portable-history-sanitizer.service';
import { PortableJournalService } from './history/portable-journal.service';
import { PortableJournalOutbox } from './history/portable-journal-outbox.service';
import { PortableJournalReconciliationService } from './history/portable-journal-reconciliation.service';
import { PortableSnapshotHistoryProjector } from './history/portable-snapshot-history-projector.service';
import { HarnessHistoryFileController } from './inbound/controllers/harness-history-file.controller';
import { HarnessRouter } from './inbound/routers/harness.router';
import { HarnessSchemaMigrationSeed } from './outbound/seed/harness-schema-migration.seed';
import { PortableFilesystem } from './portable/portable-filesystem.service';
import { PortableManifestStore } from './portable/portable-manifest.store';
import { PortableMigrationService } from './portable/portable-migration.service';
import { PortableRootResolver } from './portable/portable-root-resolver.service';
import { PortableSyncStateService } from './portable/portable-sync-state.service';
import { PortableConfigurationImportService } from './portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from './portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from './portable-resources/portable-configuration-reconciliation.service';
import { PortableConfigurationStore } from './portable-resources/portable-configuration-store.service';

@Module({
  imports: [
    forwardRef(() => ProjectsModule),
    TypeOrmModule.forFeature([HarnessTrustDecisionEntity, HarnessProjectionStateEntity, TaskCommentEntity, TraceEventEntity, ExecutionTraceEntity]),
  ],
  providers: [
    HarnessRouter,
    HarnessHistoryFileController,
    HistoryCaptureCredentialService,
    HarnessSecurityService,
    HarnessManifestParser,
    HarnessFilesystemStore,
    PortableFilesystem,
    PortableRootResolver,
    PortableMigrationService,
    PortableConfigurationStore,
    PortableConfigurationProjectionService,
    PortableConfigurationImportService,
    PortableConfigurationReconciliationService,
    PortableManifestStore,
    PortableSyncStateService,
    HarnessLocationResolver,
    HarnessEventJournal,
    HarnessCheckpointService,
    HarnessTrustPolicy,
    HarnessGitStatusService,
    HarnessReconciliationService,
    HarnessMigrationService,
    HarnessProjectionRefreshService,
    ProjectHarnessService,
    HarnessCloudBundleService,
    HarnessSchemaMigrationSeed,
    PortableHistorySanitizer,
    PortableDatabaseHistoryProjector,
    PortableDatabaseHistoryImporter,
    PortableJournalService,
    PortableHistoryProjectionService,
    PortableHistoryBundleService,
    PortableJournalOutbox,
    PortableJournalReconciliationService,
    PortableSnapshotHistoryProjector,
  ],
  exports: [
    HarnessFilesystemStore,
    PortableFilesystem,
    PortableRootResolver,
    PortableMigrationService,
    PortableConfigurationStore,
    PortableConfigurationProjectionService,
    PortableConfigurationImportService,
    PortableConfigurationReconciliationService,
    PortableManifestStore,
    PortableSyncStateService,
    HarnessLocationResolver,
    HarnessEventJournal,
    HarnessCheckpointService,
    HarnessGitStatusService,
    HarnessReconciliationService,
    HarnessMigrationService,
    ProjectHarnessService,
    HarnessCloudBundleService,
    PortableJournalService,
    PortableHistoryProjectionService,
    PortableHistoryBundleService,
    PortableJournalOutbox,
    PortableJournalReconciliationService,
    PortableSnapshotHistoryProjector,
  ],
})
export class HarnessModule {}
