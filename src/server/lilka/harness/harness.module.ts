import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectsModule } from '../projects/projects.module';
import { HarnessProjectionStateEntity } from './domain/entities/harness-projection-state.entity';
import { HarnessTrustDecisionEntity } from './domain/entities/harness-trust-decision.entity';
import { HarnessCheckpointService } from './domain/services/harness-checkpoint.service';
import { HarnessEventJournal } from './domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from './domain/services/harness-filesystem.store';
import { HarnessGitStatusService } from './domain/services/harness-git-status.service';
import { HarnessManifestParser } from './domain/services/harness-manifest-parser.service';
import { HarnessMigrationService } from './domain/services/harness-migration.service';
import { HarnessProjectionRefreshService } from './domain/services/harness-projection-refresh.service';
import { HarnessReconciliationService } from './domain/services/harness-reconciliation.service';
import { HarnessSecurityService } from './domain/services/harness-security.service';
import { HarnessTrustPolicy } from './domain/services/harness-trust-policy.service';
import { ProjectHarnessService } from './domain/services/project-harness.service';
import { HarnessRouter } from './inbound/routers/harness.router';
import { HarnessSchemaMigrationSeed } from './outbound/seed/harness-schema-migration.seed';

@Module({
  imports: [ProjectsModule, TypeOrmModule.forFeature([HarnessTrustDecisionEntity, HarnessProjectionStateEntity])],
  providers: [
    HarnessRouter,
    HarnessSecurityService,
    HarnessManifestParser,
    HarnessFilesystemStore,
    HarnessEventJournal,
    HarnessCheckpointService,
    HarnessTrustPolicy,
    HarnessGitStatusService,
    HarnessReconciliationService,
    HarnessMigrationService,
    HarnessProjectionRefreshService,
    ProjectHarnessService,
    HarnessSchemaMigrationSeed,
  ],
  exports: [
    HarnessFilesystemStore,
    HarnessEventJournal,
    HarnessCheckpointService,
    HarnessGitStatusService,
    HarnessReconciliationService,
    HarnessMigrationService,
    ProjectHarnessService,
  ],
})
export class HarnessModule {}
