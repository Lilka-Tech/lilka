import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { ModelsModule } from '../models/models.module';
import { SkillsModule } from '../skills/skills.module';
import { ToolsModule } from '../tools/tools.module';
import { AgentServiceContract } from './domain/contracts/agent-service.contract';
import { AgentEntity } from './domain/entities/agent.entity';
import { AgentToolPermissionEntity } from './domain/entities/agent-tool-permission.entity';
import { AgentsRepository } from './domain/repositories/agents.repository';
import { AgentService } from './domain/services/agent.service';
import { AgentRelationsService } from './domain/services/agent-relations.service';
import { AgentFormatter } from './inbound/formatters/agent.formatter';
import { AgentRouter } from './inbound/routers/agent.router';
import { AgentAdapter } from './outbound/adapters/agent.adapter';
import { AgentSeed } from './outbound/seed/agents.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([AgentEntity, AgentToolPermissionEntity]),
    ModelsModule,
    SkillsModule,
    ToolsModule,
  ],

  providers: [
    AgentRouter,
    AgentsRepository,
    AgentRelationsService,
    AgentService,
    AgentSeed,
    AgentAdapter,
    AgentFormatter,
    DomainErrorMapper,
    {
      provide: AgentServiceContract,
      useClass: AgentAdapter,
    },
  ],
  exports: [AgentService, AgentServiceContract],
})
export class AgentsModule {}
