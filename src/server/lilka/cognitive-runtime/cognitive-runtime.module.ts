import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionTracesModule } from '@/server/lilka/execution-traces/execution-traces.module';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { CognitiveRuntimeTurnCoordinator } from './application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionModelRegistryService } from './application/services/decision-model-registry.service';
import { DecisionTelemetryService } from './application/services/decision-telemetry.service';
import { DecisionModelEntity } from './domain/entities/decision-model.entity';
import { DecisionCandidateBuilderService } from './domain/services/decision-candidate-builder.service';
import { DecisionMaterializationService } from './domain/services/decision-materialization.service';
import { DecisionOrchestratorService } from './domain/services/decision-orchestrator.service';
import { DecisionValidationService } from './domain/services/decision-validation.service';
import { RuntimeStateBuilderService } from './domain/services/runtime-state-builder.service';
import { FakeDecisionModelAdapter } from './outbound/adapters/fake-decision-model.adapter';
import { JevDecisionModelAdapter } from './outbound/adapters/jev-decision-model.adapter';
import { CognitiveRuntimeMigrationSeed } from './outbound/seed/cognitive-runtime-migration.seed';
import { DecisionModelsSeed } from './outbound/seed/decision-models.seed';

@Module({
  imports: [TypeOrmModule.forFeature([DecisionModelEntity, ProviderEntity]), ExecutionTracesModule],
  providers: [
    CognitiveRuntimeMigrationSeed,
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
  ],
  exports: [
    DecisionOrchestratorService,
    DecisionValidationService,
    DecisionMaterializationService,
    CognitiveRuntimeTurnCoordinator,
    DecisionModelRegistryService,
    DecisionModelsSeed,
  ],
})
export class CognitiveRuntimeModule {}
