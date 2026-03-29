import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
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
  imports: [TypeOrmModule.forFeature([ToolEntity, AgentToolPermissionEntity])],
  providers: [
    ToolRouter, ToolService, ToolAdapter, ToolRegistry,
    WorkspaceToolsProvider, ToolsSeed, WorkspaceToolsPermissionsSeed,
  ],
  exports: [ToolService, ToolRegistry],
})
export class ToolsModule {}
