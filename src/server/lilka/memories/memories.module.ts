import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { MemoryContextService } from './domain/services/memory-context.service';
import { MemoryStoreLifecycleService } from './domain/services/memory-store-lifecycle.service';
import { MemoryMcpToolPolicyService } from './domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeCatalogService } from './domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from './domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from './domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from './domain/services/scoped-memory-mcp-gateway.service';
import { BuildMemoryContextUseCase } from './domain/use-cases/build-memory-context.use-case';
import { MemoryCurationWriteEntity } from './domain/entities/memory-curation-write.entity';
import { MemoryCurationAuditService } from './domain/services/memory-curation-audit.service';
import { MemoryCurationSchemaMigrationSeed } from './outbound/seed/memory-curation-schema-migration.seed';
import { MemoryRouter } from './inbound/routers/memory.router';
import { ChronicleEntity } from './domain/entities/chronicle.entity';
import { CurationBatchEntity } from './domain/entities/curation-batch.entity';
import { CurationBatchService } from './domain/services/curation-batch.service';
import { HistorySchemaMigrationSeed } from './outbound/seed/history-schema-migration.seed';
import { ChroniclePublicationService } from './domain/services/chronicle-publication.service';
import { HistorySettingEntity } from './domain/entities/history-setting.entity';
import { HistorySourceEntity } from './domain/entities/history-source.entity';
import { HistorySourceSchemaMigrationSeed } from './outbound/seed/history-source-schema-migration.seed';
import { HistoryService } from './domain/services/history.service';
import { HistoryPrivateStorageService } from './domain/services/history-private-storage.service';
import { HistoryCurationService } from './domain/services/history-curation.service';
import { CurationSourceAccessService } from './domain/services/curation-source-access.service';
import { HistoryRouter } from './inbound/routers/history.router';
import { HistoryCaptureController } from './inbound/history-capture.controller';
import { HistoryLilkaSourceService } from './domain/services/history-lilka-source.service';
import { HistoryWriteSchemaMigrationSeed } from './outbound/seed/history-write-schema-migration.seed';
import { CurationStageSchemaMigrationSeed } from './outbound/seed/curation-stage-schema-migration.seed';
import { HistoryTriggerSchemaMigrationSeed } from './outbound/seed/history-trigger-schema-migration.seed';
import { HistoryTriggerService } from './domain/services/history-trigger.service';
import { HistoryTriggerContract } from './domain/contracts/history-trigger.contract';
import { HistoryCaptureCredentialService } from './domain/services/history-capture-credential.service';
import { HistoryRecoveryService } from './domain/services/history-recovery.service';
import { HistoryReassessmentService } from './domain/services/history-reassessment.service';
import { HistoryReassessmentApplicationService } from './domain/services/history-reassessment-application.service';
import { CurationTaskToolPolicyService } from './domain/services/curation-task-tool-policy.service';
import { HistoryRetentionService } from './domain/services/history-retention.service';
import { HistoryDeletionEntity } from './domain/entities/history-deletion.entity';
import { HistoryDeletionService } from './domain/services/history-deletion.service';
import { HistoryDeletionSchemaMigrationSeed } from './outbound/seed/history-deletion-schema-migration.seed';
import { HistoryProviderDeletionService } from './domain/services/history-provider-deletion.service';
import { HistoryDeletionRouter } from './inbound/routers/history-deletion.router';
import { HistoryDeletionWorkerService } from './domain/services/history-deletion-worker.service';

@Module({
  controllers: [HistoryCaptureController],
  imports: [TypeOrmModule.forFeature([ProjectEntity, TaskEntity, MemoryCurationWriteEntity, ChronicleEntity, CurationBatchEntity, HistorySettingEntity, HistorySourceEntity, HistoryDeletionEntity]), UserSettingsModule],
  providers: [
    MemoryStoreLifecycleService,
    MemoryRouter,
    HistoryRouter,
    HistoryDeletionRouter,
    CurationBatchService,
    ChroniclePublicationService,
    HistorySchemaMigrationSeed,
    HistorySourceSchemaMigrationSeed,
    HistoryWriteSchemaMigrationSeed,
    CurationStageSchemaMigrationSeed,
    HistoryTriggerSchemaMigrationSeed,
    HistoryTriggerService,
    HistoryCaptureCredentialService,
    HistoryRecoveryService,
    HistoryReassessmentService,
    HistoryReassessmentApplicationService,
    CurationTaskToolPolicyService,
    HistoryRetentionService,
    HistoryDeletionService,
    HistoryDeletionWorkerService,
    HistoryProviderDeletionService,
    HistoryDeletionSchemaMigrationSeed,
    { provide: HistoryTriggerContract, useExisting: HistoryTriggerService },
    HistoryService,
    HistoryLilkaSourceService,
    HistoryCurationService,
    CurationSourceAccessService,
    HistoryPrivateStorageService,
    MemoryContextService,
    MemoryRuntimeCatalogService,
    MemoryRuntimeInstallService,
    MemoryMcpToolPolicyService,
    MemoryStorePathService,
    ScopedMemoryMcpGateway,
    BuildMemoryContextUseCase,
    MemoryCurationAuditService,
    MemoryCurationSchemaMigrationSeed,
  ],
  exports: [BuildMemoryContextUseCase, MemoryRuntimeCatalogService, MemoryRuntimeInstallService, MemoryMcpToolPolicyService, MemoryStorePathService, ScopedMemoryMcpGateway, MemoryCurationAuditService, CurationSourceAccessService, HistoryReassessmentService, CurationTaskToolPolicyService, HistoryTriggerSchemaMigrationSeed, HistoryTriggerService],
})
export class MemoriesModule {}
