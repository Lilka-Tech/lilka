import { Inject, Injectable } from '@nestjs/common';
import { AgentServiceContract } from '@/server/lilka/agents/domain/contracts/agent-service.contract';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class AgentWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    @Inject(AgentServiceContract) private readonly agentService: AgentServiceContract,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_agents', async () => {
      const [agents, err] = await this.agentService.findAll();
      if (err || !agents) throw err ?? new Error('Failed to list agents');
      return agents.map((agent: AgentEntity) => this.workspaceMappers.mapAgentSummary(agent));
    });

    this.register(
      'create_agent',
      async ({
        name,
        description,
        systemPrompt,
      }: {
        name: string;
        description: string;
        systemPrompt?: string;
      }) => {
        const [agent, err] = await this.agentService.create({
          name,
          description,
          systemPrompt: systemPrompt || '',
        });
        if (err || !agent) throw err ?? new Error('Failed to create agent');
        return this.resultHelper.build('agent', 'created', {
          id: agent.id,
          name: agent.name,
          navigateTo: { panel: 'AGENT_DETAIL', agentId: agent.id },
        });
      },
    );

    this.register(
      'update_agent',
      async ({
        id,
        name,
        description,
        systemPrompt,
      }: {
        id: string;
        name?: string;
        description?: string;
        systemPrompt?: string;
      }) => {
        const [agent, err] = await this.agentService.update(id, {
          name,
          description,
          systemPrompt,
        });
        if (err) throw err;
        return this.resultHelper.build('agent', 'updated', {
          id: agent?.id,
          name: agent?.name,
          navigateTo: { panel: 'AGENT_DETAIL', agentId: id },
        });
      },
    );

    this.register('delete_agent', async ({ id }: { id: string }) => {
      const [agent] = await this.agentService.findById(id);
      const [, err] = await this.agentService.delete(id);
      if (err) throw err;
      return this.resultHelper.build('agent', 'deleted', {
        id,
        name: agent?.name,
      });
    });
  }
}
