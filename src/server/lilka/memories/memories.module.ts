import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { TaskEntity } from '../tasks/domain/entities/task.entity';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { HistoryTriggerContract } from './domain/contracts/history-trigger.contract';
import { ChronicleEntity } from './domain/entities/chronicle.entity';
import { CurationBatchEntity } from './domain/entities/curation-batch.entity';
import { HistoryCaptureCoverageEntity } from './domain/entities/history-capture-coverage.entity';
import { HistoryCaptureSegmentEntity } from './domain/entities/history-capture-segment.entity';
import { HistoryDeletionEntity } from './domain/entities/history-deletion.entity';
import { HistorySettingEntity } from './domain/entities/history-setting.entity';
import { HistorySourceEntity } from './domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from './domain/entities/memory-curation-write.entity';
import { ChroniclePublicationService } from './domain/services/chronicle-publication.service';
import { CurationBatchService } from './domain/services/curation-batch.service';
import { CurationSourceAccessService } from './domain/services/curation-source-access.service';
import { CurationTaskToolPolicyService } from './domain/services/curation-task-tool-policy.service';
import { DotAgentsConsolidationService } from './domain/services/dotagents-consolidation.service';
import { DotAgentsExternalMemoryImportService } from './domain/services/dotagents-external-memory-import.service';
import { DotAgentsFileMutex } from './domain/services/dotagents-file-mutex';
import { DotAgentsMemoryFilesService } from './domain/services/dotagents-memory-files.service';
import { DotAgentsMemoryScopeService } from './domain/services/dotagents-memory-scope.service';
import { HistoryService } from './domain/services/history.service';
import { HistoryCaptureCredentialService } from './domain/services/history-capture-credential.service';
import { HistoryCurationService } from './domain/services/history-curation.service';
import { HistoryDeletionService } from './domain/services/history-deletion.service';
import { HistoryDeletionWorkerService } from './domain/services/history-deletion-worker.service';
import { HistoryLilkaSourceService } from './domain/services/history-lilka-source.service';
import { HistoryPrivateStorageService } from './domain/services/history-private-storage.service';
import { HistoryProviderDeletionService } from './domain/services/history-provider-deletion.service';
import { HistoryReassessmentService } from './domain/services/history-reassessment.service';
import { HistoryReassessmentApplicationService } from './domain/services/history-reassessment-application.service';
import { HistoryRecoveryService } from './domain/services/history-recovery.service';
import { HistoryRetentionService } from './domain/services/history-retention.service';
import { HistoryTriggerService } from './domain/services/history-trigger.service';
import { MemoryCandidateService } from './domain/services/memory-candidate.service';
import { MemoryCandidateWorker } from './domain/services/memory-candidate-worker.service';
import { MemoryContextService } from './domain/services/memory-context.service';
import { MemoryCurationAuditService } from './domain/services/memory-curation-audit.service';
import { MemoryDomainService } from './domain/services/memory-domain.service';
import { MemoryEngineAccessService } from './domain/services/memory-engine-access.service';
import { MemoryEngineExecutionSnapshotService } from './domain/services/memory-engine-execution-snapshot.service';
import { MemoryEngineMaintenanceService } from './domain/services/memory-engine-maintenance.service';
import { MemoryEngineMigrationService } from './domain/services/memory-engine-migration.service';
import { MemoryEnginePipelineService } from './domain/services/memory-engine-pipeline.service';
import { MemoryEngineRetrievalService } from './domain/services/memory-engine-retrieval.service';
import { MemoryEngineStoreService } from './domain/services/memory-engine-store.service';
import { MemoryMcpToolPolicyService } from './domain/services/memory-mcp-tool-policy.service';
import { MemorySkillPromotionService } from './domain/services/memory-skill-promotion.service';
import { MemoryStoreLifecycleService } from './domain/services/memory-store-lifecycle.service';
import { MemoryStorePathService } from './domain/services/memory-store-path.service';
import { NativeMemoryMigrationService } from './domain/services/native-memory-migration.service';
import { NativeMemoryProjectionService } from './domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from './domain/services/native-memory-store.service';
import { NativeMemorySyncWorker } from './domain/services/native-memory-sync-worker.service';
import { ScopedMemoryMcpGateway } from './domain/services/scoped-memory-mcp-gateway.service';
import { BuildMemoryContextUseCase } from './domain/use-cases/build-memory-context.use-case';
import { HistoryCaptureController } from './inbound/history-capture.controller';
import { HistoryRouter } from './inbound/routers/history.router';
import { HistoryDeletionRouter } from './inbound/routers/history-deletion.router';
import { MemoryRouter } from './inbound/routers/memory.router';
import { MemoryEngineRouter } from './inbound/routers/memory-engine.router';
@Module({
  controllers: [HistoryCaptureController],
  imports: [
    TypeOrmModule.forFeature([
      ProjectEntity,
      TaskEntity,
      MemoryCurationWriteEntity,
      ChronicleEntity,
      CurationBatchEntity,
      HistorySettingEntity,
      HistorySourceEntity,
      HistoryDeletionEntity,
      HistoryCaptureCoverageEntity,
      HistoryCaptureSegmentEntity,
    ]),
    UserSettingsModule,
  ],
  providers: [
    MemoryStoreLifecycleService,
    MemoryRouter,
    MemoryEngineRouter,
    HistoryRouter,
    HistoryDeletionRouter,
    CurationBatchService,
    ChroniclePublicationService,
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
    { provide: HistoryTriggerContract, useExisting: HistoryTriggerService },
    HistoryService,
    HistoryLilkaSourceService,
    HistoryCurationService,
    CurationSourceAccessService,
    HistoryPrivateStorageService,
    NativeMemorySyncWorker,
    NativeMemoryStoreService,
    MemoryEngineStoreService,
    MemoryEngineMigrationService,
    MemoryEngineMaintenanceService,
    MemoryEngineRetrievalService,
    MemoryEnginePipelineService,
    MemoryCandidateWorker,
    MemoryEngineExecutionSnapshotService,
    MemorySkillPromotionService,
    MemoryDomainService,
    MemoryCandidateService,
    MemoryEngineAccessService,
    NativeMemoryProjectionService,
    NativeMemoryMigrationService,
    MemoryContextService,
    MemoryMcpToolPolicyService,
    MemoryStorePathService,
    ScopedMemoryMcpGateway,
    BuildMemoryContextUseCase,
    MemoryCurationAuditService,
    DotAgentsFileMutex,
    DotAgentsMemoryFilesService,
    DotAgentsMemoryScopeService,
    DotAgentsConsolidationService,
    DotAgentsExternalMemoryImportService,
  ],
  exports: [
    NativeMemoryStoreService,
    MemoryEngineStoreService,
    MemoryEngineMigrationService,
    MemoryEngineMaintenanceService,
    MemoryEngineRetrievalService,
    MemoryEnginePipelineService,
    MemoryCandidateWorker,
    MemoryEngineExecutionSnapshotService,
    MemorySkillPromotionService,
    MemoryDomainService,
    MemoryCandidateService,
    MemoryEngineAccessService,
    NativeMemoryProjectionService,
    NativeMemoryMigrationService,
    BuildMemoryContextUseCase,
    MemoryMcpToolPolicyService,
    MemoryStorePathService,
    ScopedMemoryMcpGateway,
    MemoryCurationAuditService,
    CurationSourceAccessService,
    HistoryReassessmentService,
    CurationTaskToolPolicyService,
    HistoryTriggerService,
    HistoryCurationService,
    DotAgentsFileMutex,
    DotAgentsMemoryFilesService,
    DotAgentsMemoryScopeService,
    DotAgentsConsolidationService,
    DotAgentsExternalMemoryImportService,
  ],
})
export class MemoriesModule {}
