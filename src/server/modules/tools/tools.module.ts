import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/modules/agencies/agency.module';
import { AgentsModule } from '@/server/modules/agents/agents.module';
import { StepsModule } from '@/server/modules/steps/steps.module';
import { CommandsModule } from '@/server/modules/commands/commands.module';
import { AgentToolPermissionEntity } from '../agents/domain/entities/agent-tool-permission.entity';
import { ToolEntity } from './domain/entities/tool.entity';
import { ToolService } from './domain/services/tool.service';
import { ToolRouter } from './inbound/routers/tool.router';
import { ToolAdapter } from './outbound/adapters/tool.adapter';
import { ToolRegistry } from './outbound/ports/tool.registry';
import { WorkspaceToolsProvider } from './outbound/ports/tools/workspace-tools.provider';
import { ToolsSeed } from './outbound/seed/tool.seed';
import { WorkspaceToolsPermissionsSeed } from './outbound/seed/workspace-tools-permissions.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ToolEntity, AgentToolPermissionEntity]), AgencyModule, forwardRef(() => AgentsModule), StepsModule, CommandsModule],
  providers: [
    ToolRouter, ToolService, ToolAdapter, ToolRegistry,
    WorkspaceToolsProvider, ToolsSeed, WorkspaceToolsPermissionsSeed,
  ],
  exports: [ToolService, ToolRegistry],
})
export class ToolsModule {}
