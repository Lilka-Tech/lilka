import { Injectable } from '@nestjs/common';
import { AgentService } from '@/server/modules/lilka/agents/domain/services/agent.service';
import { mapAgentSummary } from '../workspace-tools.mappers';
import { ToolRegistry } from '../../../../ports/tool.registry';
import { BaseWorkspaceTools } from '../workspace-tools.base';

@Injectable()
export class AgentWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly agentService: AgentService,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_agents', async () => {
      const agents = await this.agentService.queryAgents();
      return agents.map(mapAgentSummary);
    });

    this.register('create_agent', async ({ name, description, systemPrompt }: { name: string; description: string; systemPrompt?: string }) => {
      const agent = await this.agentService.createAgent({ name, description, systemPrompt: systemPrompt || '' });
      return { success: true, entity: 'agent', action: 'created', id: agent.id, name: agent.name, navigateTo: { panel: 'AGENT_DETAIL', agentId: agent.id } };
    });

    this.register('update_agent', async ({ id, name, description, systemPrompt }: { id: string; name?: string; description?: string; systemPrompt?: string }) => {
      const agent = await this.agentService.updateAgent({ id, name, description, systemPrompt });
      return { success: true, entity: 'agent', action: 'updated', id: agent?.id, name: agent?.name, navigateTo: { panel: 'AGENT_DETAIL', agentId: id } };
    });

    this.register('delete_agent', async ({ id }: { id: string }) => {
      const agent = await this.agentService.queryAgentById(id);
      await this.agentService.deleteAgent(id);
      return { success: true, entity: 'agent', action: 'deleted', id, name: agent?.name };
    });
  }
}
