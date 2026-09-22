import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelEnginesModule } from '@/server/lilka/models/model-engines.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ClosedAgentExecutorService } from '@/server/lilka/messages/domain/services/resumable-agent-executor.service';
import { CognitiveEngineCatalogService } from './application/services/cognitive-engine-catalog.service';
import { CognitiveModelRouterService } from './application/services/cognitive-model-router.service';
import { CognitiveRuntimeMigrationSeed as OperationalCognitiveRuntimeMigrationSeed } from './application/services/cognitive-runtime-migration.seed';
import { CognitiveRuntimeTurnCoordinator } from './application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionModelRegistryService } from './application/services/decision-model-registry.service';
import { DecisionTelemetryService } from './application/services/decision-telemetry.service';
import { FreeModelPoolService } from './application/services/free-model-pool.service';
import { DecisionModelEntity } from './domain/entities/decision-model.entity';
import { FreeAcpCatalogRepository, FreeModelCatalogRepository } from './domain/repositories/free-model-catalog.repository';
import { DecisionCandidateBuilderService } from './domain/services/decision-candidate-builder.service';
import { DecisionMaterializationService } from './domain/services/decision-materialization.service';
import { DecisionOrchestratorService } from './domain/services/decision-orchestrator.service';
import { DecisionValidationService } from './domain/services/decision-validation.service';
import { RuntimeStateBuilderService } from './domain/services/runtime-state-builder.service';
import { FakeDecisionModelAdapter } from './outbound/adapters/fake-decision-model.adapter';
import { JevDecisionModelAdapter } from './outbound/adapters/jev-decision-model.adapter';
import { TypeOrmFreeAcpCatalogRepository, TypeOrmFreeModelCatalogRepository } from './outbound/adapters/typeorm-free-model-catalog.repository';
import { CognitiveRuntimeMigrationSeed } from './outbound/seed/cognitive-runtime-migration.seed';
import { DecisionModelsSeed } from './outbound/seed/decision-models.seed';

@Module({
  imports: [
    ModelEnginesModule,
    TypeOrmModule.forFeature([DecisionModelEntity, ProviderEntity, ModelEntity, AcpProviderEntity]),
    ExecutionTracesModule,
    OAuthConnectionsModule,
  ],
  providers: [
    CognitiveRuntimeMigrationSeed,
    OperationalCognitiveRuntimeMigrationSeed,
    DecisionModelsSeed,
    RuntimeStateBuilderService,
    DecisionCandidateBuilderService,
    DecisionValidationService,
    DecisionMaterializationService,
    DecisionOrchestratorService,
    DecisionModelRegistryService,
    DecisionTelemetryService,
    FakeDecisionModelAdapter,
    JevDecisionModelAdapter,
    CognitiveRuntimeTurnCoordinator,
    CognitiveEngineCatalogService,
    CognitiveModelRouterService,
    ClosedAgentExecutorService,
    FreeModelPoolService,
    { provide: FreeModelCatalogRepository, useClass: TypeOrmFreeModelCatalogRepository },
    { provide: FreeAcpCatalogRepository, useClass: TypeOrmFreeAcpCatalogRepository },
  ],
  exports: [
    DecisionModelRegistryService,
    CognitiveRuntimeTurnCoordinator,
    CognitiveEngineCatalogService,
    CognitiveModelRouterService,
    ClosedAgentExecutorService,
    DecisionTelemetryService,
    DecisionOrchestratorService,
    OperationalCognitiveRuntimeMigrationSeed,
  ],
})
export class CognitiveRuntimeModule {}
