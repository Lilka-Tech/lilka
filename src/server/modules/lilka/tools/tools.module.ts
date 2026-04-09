import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentToolPermissionEntity } from '../agents/domain/entities/agent-tool-permission.entity';
import { ToolGroupEntity } from './domain/entities/tool-group.entity';
import { ToolEntity } from './domain/entities/tool.entity';
import { ToolGroupService } from './domain/services/tool-group.service';
import { ToolService } from './domain/services/tool.service';
import { ToolDiscoveryService } from './domain/services/tool-discovery.service';
import { WorkspaceToolDispatcher } from './domain/services/workspace-tool-dispatcher.service';
import { ToolGroupRouter } from './inbound/routers/tool-group.router';
import { ToolRouter } from './inbound/routers/tool.router';
import { ToolAdapter } from './outbound/adapters/tool.adapter';
import { ToolRegistry } from './outbound/ports/tool.registry';
import { ToolGroupsSeed } from './outbound/seed/tool-groups.seed';
import { ToolsSeed } from './outbound/seed/tool.seed';
import { WorkspaceToolsPermissionsSeed } from './outbound/seed/workspace-tools-permissions.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ToolEntity, ToolGroupEntity, AgentToolPermissionEntity])],
  providers: [
    ToolRouter, ToolGroupRouter,
    ToolService, ToolGroupService,
    ToolAdapter, ToolRegistry,
    WorkspaceToolDispatcher,
    ToolDiscoveryService,
    ToolsSeed, ToolGroupsSeed, WorkspaceToolsPermissionsSeed,
  ],
  exports: [ToolService, ToolGroupService, ToolRegistry, ToolDiscoveryService],
})
export class ToolsModule {}
