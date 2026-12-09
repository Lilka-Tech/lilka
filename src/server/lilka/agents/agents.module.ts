import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentCapabilitiesModule } from '@/server/lilka/agents/capabilities/agent-capabilities.module';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HooksModule } from '@/server/lilka/hooks/hooks.module';
import { KnowledgeLabsModule } from '@/server/lilka/knowledge-labs/knowledge-labs.module';
import { ProjectSystemSeedContract } from '@/server/lilka/projects/domain/contracts/project-system-seed.contract';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { ModelEntity } from '../models/domain/entities/model.entity';
import { ModelsModule } from '../models/models.module';
import { StepEntity } from '../steps/domain/entities/step.entity';
import { TriggerEntity } from '../triggers/domain/entities/trigger.entity';
import { AgentRuntimeInspector } from './application/services/agent-runtime-inspection.service';
import { ProjectLilkagentSeedService } from './application/services/project-lilkagent.seed.service';
import { AgentEntity } from './domain/entities/agent.entity';
import { AgentRepository } from './domain/repositories/agent.repository';
import { AgentLilkaFreeDefaultService } from './domain/services/agent-lilka-free-default.service';
import { CopyAgentToProjectUseCase } from './domain/use-cases/copy-agent-to-project.use-case';
import { CreateAgentUseCase } from './domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from './domain/use-cases/delete-agent.use-case';
import { EvaluateSpecializedAgentPreflightUseCase } from './domain/use-cases/evaluate-specialized-agent-preflight.use-case';
import { QueryAgentByIdUseCase } from './domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from './domain/use-cases/query-agents.use-case';
import { QueryAgentsByIdsUseCase } from './domain/use-cases/query-agents-by-ids.use-case';
import { UpdateAgentUseCase } from './domain/use-cases/update-agent.use-case';
import { AgentRouter } from './inbound/routers/agent.router';
import { AgentRepositoryAdapter } from './outbound/adapters/agent.repository.adapter';
import { ProjectLilkagentSeedAdapter } from './outbound/adapters/project-system-seed.adapter';
import { AgentLayaFilesystemToolsSeed } from './outbound/seed/agent-laya-filesystem-tools.seed';
import { ContextCompressorAgentSeed } from './outbound/seed/context-compressor-agent.seed';
import { ConversationTitlerAgentSeed } from './outbound/seed/conversation-titler-agent.seed';
import { GlobalDefaultAgentSeed } from './outbound/seed/global-default-agent.seed';
import { ImprovementManagerAgentSeed } from './outbound/seed/improvement-manager-agent.seed';
import { MemoryManagerAgentSeed } from './outbound/seed/memory-manager-agent.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([AgentEntity, ToolCallPermissionEntity, ModelEntity, AcpProviderEntity, StepEntity, TriggerEntity, HookDefinitionEntity]),
    ModelsModule,
    ToolsModule,
    AgentCapabilitiesModule,
    forwardRef(() => ProjectsModule),
    SkillsModule,
    KnowledgeLabsModule,
    forwardRef(() => HooksModule),
  ],
  providers: [
    AgentRouter,
    { provide: AgentRuntimeInspector, useFactory: () => new AgentRuntimeInspector() },
    { provide: AgentRepository, useClass: AgentRepositoryAdapter },
    QueryAgentsUseCase,
    QueryAgentByIdUseCase,
    QueryAgentsByIdsUseCase,
    AgentLilkaFreeDefaultService,
    CreateAgentUseCase,
    UpdateAgentUseCase,
    DeleteAgentUseCase,
    CopyAgentToProjectUseCase,
    EvaluateSpecializedAgentPreflightUseCase,
    ProjectLilkagentSeedService,
    GlobalDefaultAgentSeed,
    {
      provide: ProjectSystemSeedContract,
      useClass: ProjectLilkagentSeedAdapter,
    },
    AgentLayaFilesystemToolsSeed,
    ContextCompressorAgentSeed,
    ConversationTitlerAgentSeed,
    MemoryManagerAgentSeed,
    ImprovementManagerAgentSeed,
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
