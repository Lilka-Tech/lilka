import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { KnowledgeLabsModule } from '@/server/lilka/knowledge-labs/knowledge-labs.module';
import { ProjectSystemSeedContract } from '@/server/lilka/projects/domain/contracts/project-system-seed.contract';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { ToolCallPermissionsModule } from '@/server/lilka/tool-call-permissions/tool-call-permissions.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { ModelEntity } from '../models/domain/entities/model.entity';
import { StepEntity } from '../steps/domain/entities/step.entity';
import { ToolCallPermissionEntity } from '../tool-call-permissions/domain/entities/tool-call-permission.entity';
import { TriggerEntity } from '../triggers/domain/entities/trigger.entity';
import { AgentRuntimeInspector } from './application/services/agent-runtime-inspection.service';
import { AgentEntity } from './domain/entities/agent.entity';
import { AgentRepository } from './domain/repositories/agent.repository';
import { CopyAgentToProjectUseCase } from './domain/use-cases/copy-agent-to-project.use-case';
import { CreateAgentUseCase } from './domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from './domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from './domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from './domain/use-cases/query-agents.use-case';
import { QueryAgentsByIdsUseCase } from './domain/use-cases/query-agents-by-ids.use-case';
import { UpdateAgentUseCase } from './domain/use-cases/update-agent.use-case';
import { AgentRouter } from './inbound/routers/agent.router';
import { ProjectLilkagentSeedService } from './domain/services/project-lilkagent.seed.service';
import { ProjectLilkagentSeedAdapter } from './outbound/adapters/project-system-seed.adapter';
import { AgentRepositoryAdapter } from './outbound/adapters/agent.repository.adapter';
import { AdvisorToolsMigrationSeed } from './outbound/seed/advisor-tools-migration.seed';
import { AgentActionSurfaceMigrationSeed } from './outbound/seed/agent-action-surface-migration.seed';
import { AgentDecisionGraphMigrationSeed } from './outbound/seed/agent-decision-graph-migration.seed';
import { AgentDefaultEngineUpgradeSeed } from './outbound/seed/agent-default-engine-upgrade.seed';
import { AgentDefaultResponsesMigrationSeed } from './outbound/seed/agent-default-responses-migration.seed';
import { AgentEmbeddedDecisionGraphMigrationSeed } from './outbound/seed/agent-embedded-decision-graph-migration.seed';
import { AgentGenerationModelMigrationSeed } from './outbound/seed/agent-generation-model-migration.seed';
import { AgentLayaFilesystemToolsSeed } from './outbound/seed/agent-laya-filesystem-tools.seed';
import { AgentSystemOneLimitRefreshSeed } from './outbound/seed/agent-system-one-limit-refresh.seed';
import { AgentSystemOneSingleQuestionSeed } from './outbound/seed/agent-system-one-single-question.seed';
import { AgentTopologyRemovalMigrationSeed } from './outbound/seed/agent-topology-removal-migration.seed';
import { AgentSeed } from './outbound/seed/agents.seed';
import { ContextCompressorAgentSeed } from './outbound/seed/context-compressor-agent.seed';
import { ConversationTitlerAgentSeed } from './outbound/seed/conversation-titler-agent.seed';
import { DecisionEngineRemovalMigrationSeed } from './outbound/seed/decision-engine-removal-migration.seed';
import { EntityEmojiRemovalSeed } from './outbound/seed/entity-emoji-removal.seed';
import { ExecutionSequenceMigrationSeed } from './outbound/seed/execution-sequence-migration.seed';
import { ImprovementManagerAgentSeed } from './outbound/seed/improvement-manager-agent.seed';
import { InjectionTogglesMigrationSeed } from './outbound/seed/injection-toggles-migration.seed';
import { MemoryManagerAgentSeed } from './outbound/seed/memory-manager-agent.seed';
import { LilkagentProjectsMigrationSeed } from './outbound/seed/lilkagent-projects-migration.seed';
import { VideoEditorAgentSeed } from './outbound/seed/video-editor-agent.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([AgentEntity, ToolCallPermissionEntity, ModelEntity, AcpProviderEntity, StepEntity, TriggerEntity, HookDefinitionEntity]),
    ToolsModule,
    ToolCallPermissionsModule,
    forwardRef(() => ProjectsModule),
    SkillsModule,
    KnowledgeLabsModule,
  ],
  providers: [
    AgentRouter,
    { provide: AgentRuntimeInspector, useFactory: () => new AgentRuntimeInspector() },
    { provide: AgentRepository, useClass: AgentRepositoryAdapter },
    QueryAgentsUseCase,
    QueryAgentByIdUseCase,
    QueryAgentsByIdsUseCase,
    CreateAgentUseCase,
    UpdateAgentUseCase,
    DeleteAgentUseCase,
    CopyAgentToProjectUseCase,
    ProjectLilkagentSeedService,
    LilkagentProjectsMigrationSeed,
    {
      provide: ProjectSystemSeedContract,
      useClass: ProjectLilkagentSeedAdapter,
    },
    AgentSeed,
    AgentDefaultResponsesMigrationSeed,
    AgentActionSurfaceMigrationSeed,
    AgentGenerationModelMigrationSeed,
    AgentDecisionGraphMigrationSeed,
    AgentEmbeddedDecisionGraphMigrationSeed,
    AgentDefaultEngineUpgradeSeed,
    AgentSystemOneLimitRefreshSeed,
    AgentSystemOneSingleQuestionSeed,
    AgentLayaFilesystemToolsSeed,
    DecisionEngineRemovalMigrationSeed,
    AdvisorToolsMigrationSeed,
    InjectionTogglesMigrationSeed,
    EntityEmojiRemovalSeed,
    ExecutionSequenceMigrationSeed,
    AgentTopologyRemovalMigrationSeed,
    ContextCompressorAgentSeed,
    ConversationTitlerAgentSeed,
    MemoryManagerAgentSeed,
    ImprovementManagerAgentSeed,
    VideoEditorAgentSeed,
  ],
  exports: [
    AgentRepository,
    QueryAgentsUseCase,
    QueryAgentByIdUseCase,
    QueryAgentsByIdsUseCase,
    CreateAgentUseCase,
    UpdateAgentUseCase,
    DeleteAgentUseCase,
    CopyAgentToProjectUseCase,
    ProjectSystemSeedContract,
    ProjectLilkagentSeedService,
  ],
})
export class AgentsModule {}
