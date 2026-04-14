import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { AgentService } from '@/server/lilka/agents/domain/services/agent.service';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class AgentWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly agentService: AgentService,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_agents', async () => {
      const agents = await this.agentService.queryAgents();
      return agents.map((agent) => this.workspaceMappers.mapAgentSummary(agent));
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
        const agent = await this.agentService.createAgent({
          name,
          description,
          systemPrompt: systemPrompt || '',
        });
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
        const agent = await this.agentService.updateAgent({ id, name, description, systemPrompt });
        return this.resultHelper.build('agent', 'updated', {
          id: agent?.id,
          name: agent?.name,
          navigateTo: { panel: 'AGENT_DETAIL', agentId: id },
        });
      },
    );

    this.register('delete_agent', async ({ id }: { id: string }) => {
      const agent = await this.agentService.queryAgentById(id);
      await this.agentService.deleteAgent(id);
      return this.resultHelper.build('agent', 'deleted', {
        id,
        name: agent?.name,
      });
    });
  }
}
