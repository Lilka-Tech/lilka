import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MessagesModule } from '../messages/messages.module';
import { ToolsModule } from '../tools/tools.module';
import { AgentEntity } from './domain/entities/agent.entity';
import { AgentToolPermissionEntity } from './domain/entities/agent-tool-permission.entity';
import { AgentRelationsService } from './domain/services/agent-relations.service';
import { AgentService } from './domain/services/agent.service';
import { AgentRouter } from './inbound/routers/agent.router';
import { AgentWorkspaceRegistrar } from './domain/adapters/workspace-data.registrar';
import { AgentSeed } from './outbound/seed/agent.seed';

@Module({
  imports: [
    TypeOrmModule.forFeature([AgentEntity, AgentToolPermissionEntity]),
    MessagesModule,
    ToolsModule,
  ],

  providers: [AgentRouter, AgentRelationsService, AgentService, AgentSeed, AgentWorkspaceRegistrar],
  exports: [AgentService],
})
export class AgentsModule {}
