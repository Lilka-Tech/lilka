import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { McpsModule } from '@/server/lilka/mcps/mcps.module';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SecretsModule } from '@/server/lilka/secrets/secrets.module';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { ExplorationRunnerService } from './application/services/exploration-runner.service';
import { DecisionClientContract } from './domain/contracts/decision-client.contract';
import { McpFacetSourceContract } from './domain/contracts/mcp-facet-source.contract';
import { DecisionExplorationEngineService } from './domain/services/decision-exploration-engine.service';
import { DossierBuilderService } from './domain/services/dossier-builder.service';
import { ExplorationStateBuilder } from './domain/services/exploration-state.builder';
import { McpFacetCompilerService } from './domain/services/mcp-facet-compiler.service';
import { ParameterSpaceCompiler } from './domain/services/parameter-space.compiler';
import { DecisionModelHttpAdapter } from './outbound/adapters/decision-model-http.adapter';
import { McpFacetSourceAdapter } from './outbound/adapters/mcp-facet-source.adapter';
import { CodeIntelligenceExplorationPack } from './outbound/adapters/packs/code-intelligence-exploration.pack';
import { FilesystemExplorationPack } from './outbound/adapters/packs/filesystem-exploration.pack';
import { GitReviewExplorationPack } from './outbound/adapters/packs/git-review-exploration.pack';
import { ProjectSystemOneSettingsRepository } from './outbound/adapters/project-system-one-settings.repository';

@Module({
  imports: [GlobalModule, TypeOrmModule.forFeature([ProjectEntity, UserSettingsEntity]), ModelsModule, McpsModule, FilesystemModule, SecretsModule],
  providers: [
    ParameterSpaceCompiler,
    ExplorationStateBuilder,
    DossierBuilderService,
    McpFacetCompilerService,
    DecisionExplorationEngineService,
    DecisionModelHttpAdapter,
    {
      provide: DecisionClientContract,
      useExisting: DecisionModelHttpAdapter,
    },
    McpFacetSourceAdapter,
    {
      provide: McpFacetSourceContract,
      useExisting: McpFacetSourceAdapter,
    },
    FilesystemExplorationPack,
    CodeIntelligenceExplorationPack,
    GitReviewExplorationPack,
    ProjectSystemOneSettingsRepository,
    ExplorationRunnerService,
  ],
  exports: [ExplorationRunnerService],
})
export class ExplorationModule {}
