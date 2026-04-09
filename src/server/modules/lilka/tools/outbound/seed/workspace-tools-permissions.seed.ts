import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentToolPermissionEntity } from '@/server/modules/lilka/agents/domain/entities/agent-tool-permission.entity';
import { ToolService } from '../../domain/services/tool.service';
import { AgentService } from '@/server/modules/lilka/agents/domain/services/agent.service';
import { WorkspaceToolSchemas } from './tools/lilka-workspace-tools/workspace.tools';

const DEFAULT_AGENT_NAME = 'Assistente Geral';
const DESTRUCTIVE_TOOLS = ['delete_agency', 'delete_agent', 'delete_step'];

@Injectable()
export class WorkspaceToolsPermissionsSeed implements OnApplicationBootstrap {
  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly toolService: ToolService,
    @InjectRepository(AgentToolPermissionEntity)
    private readonly permissionRepo: Repository<AgentToolPermissionEntity>,
  ) {}

  async onApplicationBootstrap() {
    await this.seedPermissions();
  }

  private async seedPermissions() {
    const agentService = this.moduleRef.get(AgentService, { strict: false });

    const agents = await agentService.queryAgents();
    const defaultAgent = agents.find((a: any) => a.name === DEFAULT_AGENT_NAME);
    if (!defaultAgent) return;

    const toolNames = Object.keys(WorkspaceToolSchemas);

    for (const toolName of toolNames) {
      const tools = await this.toolService.queryTools({ name: toolName });
      const toolEntity = tools[0];
      if (!toolEntity) continue;

      const existing = await this.permissionRepo.findOne({
        where: { agentId: defaultAgent.id, toolId: toolEntity.id },
      });
      if (existing) continue;

      await this.permissionRepo.save({
        agentId: defaultAgent.id,
        toolId: toolEntity.id,
        needsApproval: DESTRUCTIVE_TOOLS.includes(toolName),
      });
    }
  }
}
