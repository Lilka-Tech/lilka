import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelsModule } from '../models/models.module';
import { SkillsModule } from '../skills/skills.module';
import { ToolsModule } from '../tools/tools.module';
import { ModelServiceContract } from './domain/contracts/model-service.contract';
import { SkillServiceContract } from './domain/contracts/skill-service.contract';
import { AgentEntity } from './domain/entities/agent.entity';
import { AgentMcpPermissionEntity } from './domain/entities/agent-mcp-permission.entity';
import { AgentToolPermissionEntity } from './domain/entities/agent-tool-permission.entity';
import { AgentRepository } from './domain/repositories/agent.repository';
import { AgentPermissionRepository } from './domain/repositories/agent-permission.repository';
import { CreateAgentUseCase } from './domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from './domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from './domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from './domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from './domain/use-cases/update-agent.use-case';
import { AgentFormatter } from './inbound/formatters/agent.formatter';
import { AgentRouter } from './inbound/routers/agent.router';
import { ModelServiceAdapter } from './outbound/adapters/model-service.adapter';
import { SkillServiceAdapter } from './outbound/adapters/skill-service.adapter';
import { AgentSeed } from './outbound/seed/agents.seed';

@Module({
  imports: [TypeOrmModule.forFeature([AgentEntity, AgentToolPermissionEntity, AgentMcpPermissionEntity]), ModelsModule, SkillsModule, ToolsModule],

  providers: [
    AgentRouter,
    AgentRepository,
    AgentPermissionRepository,
    QueryAgentsUseCase,
    QueryAgentByIdUseCase,
    CreateAgentUseCase,
    UpdateAgentUseCase,
    DeleteAgentUseCase,
    AgentSeed,
    AgentFormatter,
    {
      provide: ModelServiceContract,
      useClass: ModelServiceAdapter,
    },
    {
      provide: SkillServiceContract,
      useClass: SkillServiceAdapter,
    },
  ],
  exports: [QueryAgentByIdUseCase, QueryAgentsUseCase, CreateAgentUseCase, UpdateAgentUseCase, DeleteAgentUseCase, AgentRepository, AgentPermissionRepository],
})
export class AgentsModule {}
