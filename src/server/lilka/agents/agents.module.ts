import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { CognitiveRuntimeModule } from '@/server/lilka/cognitive-runtime/cognitive-runtime.module';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { CognitivePolicyMigrationSeed } from '@/server/lilka/cognitive-runtime/outbound/seed/cognitive-policy-migration.seed';
import { KnowledgeLabsModule } from '@/server/lilka/knowledge-labs/knowledge-labs.module';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { ModelEntity } from '../models/domain/entities/model.entity';
import { StepEntity } from '../steps/domain/entities/step.entity';
import { ToolCallPermissionEntity } from '../tool-call-permissions/domain/entities/tool-call-permission.entity';
import { TriggerEntity } from '../triggers/domain/entities/trigger.entity';
import { AgentEntity } from './domain/entities/agent.entity';
import { AgentRepository } from './domain/repositories/agent.repository';
import { CopyAgentToProjectUseCase } from './domain/use-cases/copy-agent-to-project.use-case';
import { CreateAgentUseCase } from './domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from './domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from './domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from './domain/use-cases/query-agents.use-case';
import { QueryAgentsByIdsUseCase } from './domain/use-cases/query-agents-by-ids.use-case';
import { QueryDecisionModelsUseCase } from './domain/use-cases/query-decision-models.use-case';
import { UpdateAgentUseCase } from './domain/use-cases/update-agent.use-case';
import { AgentRouter } from './inbound/routers/agent.router';
import { AgentRepositoryAdapter } from './outbound/adapters/agent.repository.adapter';
import { AdvisorToolsMigrationSeed } from './outbound/seed/advisor-tools-migration.seed';
import { AgentCompositionSeedService } from './outbound/seed/agent-composition-seed.service';
import { AgentSeed } from './outbound/seed/agents.seed';
import { ConversationTitlerAgentSeed } from './outbound/seed/conversation-titler-agent.seed';
import { EntityEmojiRemovalSeed } from './outbound/seed/entity-emoji-removal.seed';
import { ExecutionSequenceMigrationSeed } from './outbound/seed/execution-sequence-migration.seed';
import { ImprovementManagerAgentSeed } from './outbound/seed/improvement-manager-agent.seed';
import { InjectionTogglesMigrationSeed } from './outbound/seed/injection-toggles-migration.seed';
import { MemoryManagerAgentSeed } from './outbound/seed/memory-manager-agent.seed';
import { RuntimeBehaviorOverridesMigrationSeed } from './outbound/seed/runtime-behavior-overrides-migration.seed';
import { VideoEditorAgentSeed } from './outbound/seed/video-editor-agent.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([AgentEntity, ToolCallPermissionEntity, ModelEntity, AcpProviderEntity, StepEntity, TriggerEntity, DecisionModelEntity]),
    CognitiveRuntimeModule,
    ToolsModule,
    forwardRef(() => ProjectsModule),
    SkillsModule,
    KnowledgeLabsModule,
  ],
  providers: [
    AgentRouter,
    AgentCompositionSeedService,
    { provide: AgentRepository, useClass: AgentRepositoryAdapter },
    QueryAgentsUseCase,
    QueryAgentByIdUseCase,
    QueryAgentsByIdsUseCase,
    QueryDecisionModelsUseCase,
    CreateAgentUseCase,
    UpdateAgentUseCase,
    DeleteAgentUseCase,
    CopyAgentToProjectUseCase,
    CognitivePolicyMigrationSeed,
    AgentSeed,
    AdvisorToolsMigrationSeed,
    InjectionTogglesMigrationSeed,
    RuntimeBehaviorOverridesMigrationSeed,
    EntityEmojiRemovalSeed,
    ExecutionSequenceMigrationSeed,
    ConversationTitlerAgentSeed,
    MemoryManagerAgentSeed,
    ImprovementManagerAgentSeed,
    VideoEditorAgentSeed,
  ],
  exports: [
    AgentCompositionSeedService,
    AgentRepository,
    QueryAgentsUseCase,
    QueryAgentByIdUseCase,
    QueryAgentsByIdsUseCase,
    CreateAgentUseCase,
    UpdateAgentUseCase,
    DeleteAgentUseCase,
    CopyAgentToProjectUseCase,
  ],
})
export class AgentsModule {}
