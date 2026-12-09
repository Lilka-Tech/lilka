import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExternalRulesImportService } from '@/server/lilka/harness/application/services/external-rules-import.service';
import { HarnessCheckpointService } from '@/server/lilka/harness/application/services/harness-checkpoint.service';
import { HarnessCloudBundleService } from '@/server/lilka/harness/application/services/harness-cloud-bundle.service';
import { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/application/services/harness-projection-refresh.service';
import { OnboardingInterviewService } from '@/server/lilka/harness/application/services/onboarding-interview.service';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TaskCommentEntity } from '@/server/lilka/task-comments/domain/entities/task-comment.entity';
import { KnowledgeLabsModule } from '../knowledge-labs/knowledge-labs.module';
import { HistoryCaptureCredentialService } from '../memories/domain/services/history-capture-credential.service';
import { MemoriesModule } from '../memories/memories.module';
import { ProjectsModule } from '../projects/projects.module';
import { HarnessGitStatusService } from './domain/services/harness-git-status.service';
import { PortableDatabaseHistoryImporter } from './history/portable-database-history-importer.service';
import { PortableDatabaseHistoryProjector } from './history/portable-database-history-projector.service';
import { PortableHistoryBundleService } from './history/portable-history-bundle.service';
import { PortableHistoryProjectionService } from './history/portable-history-projection.service';
import { PortableHistorySanitizer } from './history/portable-history-sanitizer.service';
import { PortableJournalService } from './history/portable-journal.service';
import { HarnessHistoryFileController } from './inbound/controllers/harness-history-file.controller';
import { HarnessRouter } from './inbound/routers/harness.router';
import { PortableFilesystem } from './portable/portable-filesystem.service';
import { PortableManifestStore } from './portable/portable-manifest.store';
import { PortableRootResolver } from './portable/portable-root-resolver.service';
import { PortableSyncStateService } from './portable/portable-sync-state.service';
import { PortableConfigurationImportService } from './portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from './portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from './portable-resources/portable-configuration-reconciliation.service';
import { PortableConfigurationStore } from './portable-resources/portable-configuration-store.service';

@Module({
  imports: [
    MemoriesModule,
    forwardRef(() => ProjectsModule),
    forwardRef(() => KnowledgeLabsModule),
    TypeOrmModule.forFeature([TaskCommentEntity, TraceEventEntity, ExecutionTraceEntity]),
  ],
  providers: [
    HarnessRouter,
    HarnessHistoryFileController,
    HistoryCaptureCredentialService,
    PortableFilesystem,
    PortableRootResolver,
    PortableConfigurationStore,
    PortableConfigurationProjectionService,
    PortableConfigurationImportService,
    PortableConfigurationReconciliationService,
    PortableManifestStore,
    PortableSyncStateService,
    HarnessLocationResolver,
    HarnessCheckpointService,
    HarnessGitStatusService,
    HarnessProjectionRefreshService,
    ProjectHarnessService,
    HarnessCloudBundleService,
    PortableHistorySanitizer,
    PortableDatabaseHistoryProjector,
    PortableDatabaseHistoryImporter,
    PortableJournalService,
    PortableHistoryProjectionService,
    PortableHistoryBundleService,
    ExternalRulesImportService,
    OnboardingInterviewService,
  ],
  exports: [
    PortableFilesystem,
    PortableRootResolver,
    PortableConfigurationStore,
    HarnessLocationResolver,
    HarnessCheckpointService,
    HarnessGitStatusService,
    ProjectHarnessService,
    HarnessCloudBundleService,
    ExternalRulesImportService,
    OnboardingInterviewService,
  ],
})
export class HarnessModule {}
