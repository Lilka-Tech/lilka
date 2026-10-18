import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { KnowledgeUploadAttemptService } from './domain/services/knowledge-upload-attempt.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConnectorsModule } from '@/server/lilka/connectors/connectors.module';
import { ConversationAutoIngestContract } from '@/server/lilka/conversations/domain/contracts/conversation-auto-ingest.contract';
import { DatabaseModule } from '@/server/lilka/database/database.module';
import { ProjectDefaultKnowledgeLabContract } from '@/server/lilka/projects/domain/contracts/project-default-knowledge-lab.contract';
import { KnowledgeConnectorReader } from './domain/contracts/knowledge-connector-reader.contract';
import { VectorExtensionContract } from './domain/contracts/vector-extension.contract';
import { AgentKnowledgeLabBindingEntity } from './domain/entities/agent-knowledge-lab-binding.entity';
import { KnowledgeArtifactEntity } from './domain/entities/knowledge-artifact.entity';
import { KnowledgeChunkEntity } from './domain/entities/knowledge-chunk.entity';
import { KnowledgeEntityEdgeEntity } from './domain/entities/knowledge-entity-edge.entity';
import { KnowledgeIngestionJobEntity } from './domain/entities/knowledge-ingestion-job.entity';
import { KnowledgeLabEntity } from './domain/entities/knowledge-lab.entity';
import { KnowledgeNoteEntity } from './domain/entities/knowledge-note.entity';
import { KnowledgeSourceEntity } from './domain/entities/knowledge-source.entity';
import { KnowledgeSourceVersionEntity } from './domain/entities/knowledge-source-version.entity';
import { KnowledgeArtifactRepository } from './domain/repositories/knowledge-artifact.repository';
import { KnowledgeChunkRepository } from './domain/repositories/knowledge-chunk.repository';
import { KnowledgeLabRepository } from './domain/repositories/knowledge-lab.repository';
import { KnowledgeNoteRepository } from './domain/repositories/knowledge-note.repository';
import { KnowledgeSourceRepository } from './domain/repositories/knowledge-source.repository';
import { AgentKnowledgeLabBindingService } from './domain/services/agent-knowledge-lab-binding.service';
import { EnsureProjectDefaultKnowledgeLabService } from './domain/services/ensure-project-default-knowledge-lab.service';
import { EntityExtractorService } from './domain/services/entity-extractor.service';
import { KnowledgeAccessPolicyService } from './domain/services/knowledge-access-policy.service';
import { KnowledgeGraphService } from './domain/services/knowledge-graph.service';
import { KnowledgePortableService } from './domain/services/knowledge-portable.service';
import { KnowledgeReconciliationService } from './domain/services/knowledge-reconciliation.service';
import { KnowledgeRetrievalService } from './domain/services/knowledge-retrieval.service';
import { KnowledgeSourceExtractorService } from './domain/services/knowledge-source-extractor.service';
import { KnowledgeVectorStoreService } from './domain/services/knowledge-vector-store.service';
import { LocalEmbeddingProviderService } from './domain/services/local-embedding-provider.service';
import { AddKnowledgeSourceUseCase } from './domain/use-cases/add-knowledge-source.use-case';
import { CreateKnowledgeArtifactUseCase } from './domain/use-cases/create-knowledge-artifact.use-case';
import { CreateKnowledgeLabUseCase } from './domain/use-cases/create-knowledge-lab.use-case';
import { CreateKnowledgeNoteUseCase } from './domain/use-cases/create-knowledge-note.use-case';
import { DeleteKnowledgeLabUseCase } from './domain/use-cases/delete-knowledge-lab.use-case';
import { IncorporateDerivedKnowledgeUseCase } from './domain/use-cases/incorporate-derived-knowledge.use-case';
import { IngestProjectHistoryUseCase } from './domain/use-cases/ingest-project-history.use-case';
import { ProcessKnowledgeSourceUseCase } from './domain/use-cases/process-knowledge-source.use-case';
import { QueryKnowledgeLabByIdUseCase } from './domain/use-cases/query-knowledge-lab-by-id.use-case';
import { QueryKnowledgeLabsUseCase } from './domain/use-cases/query-knowledge-labs.use-case';
import { RemoveKnowledgeSourceUseCase } from './domain/use-cases/remove-knowledge-source.use-case';
import { SearchKnowledgeUseCase } from './domain/use-cases/search-knowledge.use-case';
import { UpdateKnowledgeLabUseCase } from './domain/use-cases/update-knowledge-lab.use-case';
import { UpdateKnowledgeNoteUseCase } from './domain/use-cases/update-knowledge-note.use-case';
import { KnowledgeUploadController } from './inbound/controllers/knowledge-upload.controller';
import { KnowledgeLabsRouter } from './inbound/routers/knowledge-labs.router';
import { ConversationAutoIngestAdapter } from './outbound/adapters/conversation-auto-ingest.adapter';
import { KnowledgeArtifactRepositoryAdapter } from './outbound/adapters/knowledge-artifact.repository.adapter';
import { KnowledgeChunkRepositoryAdapter } from './outbound/adapters/knowledge-chunk.repository.adapter';
import { KnowledgeConnectorReaderAdapter } from './outbound/adapters/knowledge-connector-reader.adapter';
import { KnowledgeLabRepositoryAdapter } from './outbound/adapters/knowledge-lab.repository.adapter';
import { KnowledgeNoteRepositoryAdapter } from './outbound/adapters/knowledge-note.repository.adapter';
import { KnowledgeSourceRepositoryAdapter } from './outbound/adapters/knowledge-source.repository.adapter';
import { ProjectDefaultKnowledgeLabAdapter } from './outbound/adapters/project-default-knowledge-lab.adapter';
import { VectorExtensionAdapter } from './outbound/adapters/vector-extension.adapter';
import { KnowledgeLabProjectOwnershipMigrationSeed } from './outbound/seed/knowledge-lab-project-ownership-migration.seed';
import { KnowledgeV2MigrationSeed } from './outbound/seed/knowledge-v2-migration.seed';
import { ProjectDefaultKnowledgeLabMigrationSeed } from './outbound/seed/project-default-knowledge-lab-migration.seed';

@Module({
  imports: [
    UserSettingsModule,
    ConnectorsModule,
    DatabaseModule,
    TypeOrmModule.forFeature([
      KnowledgeLabEntity,
      KnowledgeSourceEntity,
      KnowledgeChunkEntity,
      KnowledgeNoteEntity,
      KnowledgeArtifactEntity,
      KnowledgeSourceVersionEntity,
      KnowledgeIngestionJobEntity,
      AgentKnowledgeLabBindingEntity,
      KnowledgeEntityEdgeEntity,
    ]),
  ],
  providers: [
    KnowledgeLabsRouter,
    KnowledgeUploadController,
    KnowledgeUploadAttemptService,
    { provide: KnowledgeLabRepository, useClass: KnowledgeLabRepositoryAdapter },
    { provide: KnowledgeSourceRepository, useClass: KnowledgeSourceRepositoryAdapter },
    { provide: KnowledgeChunkRepository, useClass: KnowledgeChunkRepositoryAdapter },
    { provide: KnowledgeNoteRepository, useClass: KnowledgeNoteRepositoryAdapter },
    { provide: KnowledgeArtifactRepository, useClass: KnowledgeArtifactRepositoryAdapter },
    { provide: KnowledgeConnectorReader, useClass: KnowledgeConnectorReaderAdapter },
    QueryKnowledgeLabsUseCase,
    QueryKnowledgeLabByIdUseCase,
    CreateKnowledgeLabUseCase,
    UpdateKnowledgeLabUseCase,
    DeleteKnowledgeLabUseCase,
    AddKnowledgeSourceUseCase,
    RemoveKnowledgeSourceUseCase,
    ProcessKnowledgeSourceUseCase,
    SearchKnowledgeUseCase,
    CreateKnowledgeNoteUseCase,
    UpdateKnowledgeNoteUseCase,
    CreateKnowledgeArtifactUseCase,
    AgentKnowledgeLabBindingService,
    KnowledgeAccessPolicyService,
    KnowledgeV2MigrationSeed,
    KnowledgeLabProjectOwnershipMigrationSeed,
    ProjectDefaultKnowledgeLabMigrationSeed,
    EnsureProjectDefaultKnowledgeLabService,
    EntityExtractorService,
    KnowledgeGraphService,
    KnowledgeVectorStoreService,
    { provide: VectorExtensionContract, useClass: VectorExtensionAdapter },
    { provide: ProjectDefaultKnowledgeLabContract, useClass: ProjectDefaultKnowledgeLabAdapter },
    { provide: ConversationAutoIngestContract, useClass: ConversationAutoIngestAdapter },
    IngestProjectHistoryUseCase,
    KnowledgeRetrievalService,
    KnowledgeSourceExtractorService,
    LocalEmbeddingProviderService,
    IncorporateDerivedKnowledgeUseCase,
    KnowledgeReconciliationService,
    KnowledgePortableService,
  ],
  exports: [
    KnowledgeLabRepository,
    KnowledgeSourceRepository,
    KnowledgeChunkRepository,
    KnowledgeNoteRepository,
    KnowledgeArtifactRepository,
    QueryKnowledgeLabsUseCase,
    QueryKnowledgeLabByIdUseCase,
    CreateKnowledgeLabUseCase,
    UpdateKnowledgeLabUseCase,
    DeleteKnowledgeLabUseCase,
    AddKnowledgeSourceUseCase,
    RemoveKnowledgeSourceUseCase,
    ProcessKnowledgeSourceUseCase,
    SearchKnowledgeUseCase,
    CreateKnowledgeNoteUseCase,
    UpdateKnowledgeNoteUseCase,
    CreateKnowledgeArtifactUseCase,
    AgentKnowledgeLabBindingService,
    KnowledgeAccessPolicyService,
    KnowledgeRetrievalService,
    KnowledgeSourceExtractorService,
    LocalEmbeddingProviderService,
    IncorporateDerivedKnowledgeUseCase,
    EnsureProjectDefaultKnowledgeLabService,
    ProjectDefaultKnowledgeLabContract,
    IngestProjectHistoryUseCase,
    ConversationAutoIngestContract,
    KnowledgeGraphService,
    KnowledgeVectorStoreService,
    KnowledgePortableService,
  ],
})
export class KnowledgeLabsModule {}
