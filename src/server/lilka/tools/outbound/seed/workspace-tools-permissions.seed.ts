import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { AgentServiceContract } from '@/server/lilka/agents/domain/contracts/agent-service.contract';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentsRepository } from '@/server/lilka/agents/domain/repositories/agents.repository';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { WorkspaceToolSchemas } from '../../outbound/registry/tools/lilka-workspace-tools/workspace.config';

const DEFAULT_AGENT_NAME = 'Assistente Geral';
const DESTRUCTIVE_TOOLS = ['delete_agency', 'delete_agent', 'delete_step'];

@Injectable()
export class WorkspaceToolsPermissionsSeed implements OnApplicationBootstrap {
  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly queryToolsUseCase: QueryToolsUseCase,
  ) {}

  async onApplicationBootstrap() {
    await this.seedPermissions();
  }

  private async seedPermissions() {
    const agentService = this.moduleRef.get(AgentServiceContract, { strict: false });
    const agentsRepository = this.moduleRef.get(AgentsRepository, { strict: false });

    const [agents, agentsErr] = await agentService.findAll();
    if (agentsErr || !agents) return;

    const defaultAgent = agents.find((a: AgentEntity) => a.name === DEFAULT_AGENT_NAME);
    if (!defaultAgent) return;

    const toolNames = Object.keys(WorkspaceToolSchemas);

    for (const toolName of toolNames) {
      const tools = await this.queryToolsUseCase.execute({ name: toolName });
      const toolEntity = tools[0];
      if (!toolEntity) continue;

      const existing = await agentsRepository.findToolPermission(defaultAgent.id, toolEntity.id);
      if (existing) continue;

      await agentsRepository.saveToolPermission({
        agentId: defaultAgent.id,
        toolId: toolEntity.id,
        needsApproval: DESTRUCTIVE_TOOLS.includes(toolName),
      });
    }
  }
}
