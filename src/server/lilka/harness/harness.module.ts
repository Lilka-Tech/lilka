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
import { HarnessRouter } from './inbound/routers/harness.router';
import { HarnessSchemaMigrationSeed } from './outbound/seed/harness-schema-migration.seed';

@Module({
  imports: [
    forwardRef(() => ProjectsModule),
    TypeOrmModule.forFeature([HarnessTrustDecisionEntity, HarnessProjectionStateEntity, TaskCommentEntity, TraceEventEntity, ExecutionTraceEntity]),
  ],
  providers: [
    HarnessRouter,
    HarnessSecurityService,
    HarnessManifestParser,
    HarnessFilesystemStore,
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
  ],
  exports: [
    HarnessFilesystemStore,
    HarnessLocationResolver,
    HarnessEventJournal,
    HarnessCheckpointService,
    HarnessGitStatusService,
    HarnessReconciliationService,
    HarnessMigrationService,
    ProjectHarnessService,
    HarnessCloudBundleService,
  ],
})
export class HarnessModule {}
