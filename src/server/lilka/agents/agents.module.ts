import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { ModelsModule } from '../models/models.module';
import { SkillsModule } from '../skills/skills.module';
import { ToolsModule } from '../tools/tools.module';
import { AgentServiceContract } from './domain/contracts/agent-service.contract';
import { AgentEntity } from './domain/entities/agent.entity';
import { AgentToolPermissionEntity } from './domain/entities/agent-tool-permission.entity';
import { AgentRepository } from './domain/repositories/agent.repository';
import { CreateAgentUseCase } from './domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from './domain/use-cases/delete-agent.use-case';
import { GetAgentWithToolsUseCase } from './domain/use-cases/get-agent-with-tools.use-case';
import { GetEnabledToolsForAgentUseCase } from './domain/use-cases/get-enabled-tools-for-agent.use-case';
import { QueryAgentByIdUseCase } from './domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from './domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from './domain/use-cases/update-agent.use-case';
import { AgentFormatter } from './inbound/formatters/agent.formatter';
import { AgentRouter } from './inbound/routers/agent.router';
import { AgentAdapter } from './outbound/adapters/agent.adapter';
import { AgentSeed } from './outbound/seed/agents.seed';

@Module({
  imports: [TypeOrmModule.forFeature([AgentEntity, AgentToolPermissionEntity]), ModelsModule, SkillsModule, ToolsModule],

  providers: [
    AgentRouter,
    AgentRepository,
    QueryAgentsUseCase,
    QueryAgentByIdUseCase,
    CreateAgentUseCase,
    UpdateAgentUseCase,
    DeleteAgentUseCase,
    GetAgentWithToolsUseCase,
    GetEnabledToolsForAgentUseCase,
    AgentSeed,
    AgentAdapter,
    AgentFormatter,
    DomainErrorMapper,
    {
      provide: AgentServiceContract,
      useClass: AgentAdapter,
    },
  ],
  exports: [AgentServiceContract, QueryAgentByIdUseCase, QueryAgentsUseCase],
})
export class AgentsModule {}
