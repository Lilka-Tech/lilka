import { Injectable } from '@nestjs/common';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class AgentWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly deleteAgentUseCase: DeleteAgentUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_agents', async () => {
      const agents = await this.queryAgentsUseCase.execute();
      return agents.map((agent: AgentEntity) => this.workspaceMappers.mapAgentSummary(agent));
    });

    this.register('create_agent', async ({ name, description, systemPrompt }: { name: string; description: string; systemPrompt?: string }) => {
      const agent = await this.createAgentUseCase.execute({
        name,
        description,
        systemPrompt: systemPrompt || '',
      });
      return WorkspaceToolResultHelper.build('agent', 'created', {
        id: agent.id,
        name: agent.name,
        navigateTo: { panel: 'AGENT_DETAIL', agentId: agent.id },
      });
    });

    this.register(
      'update_agent',
      async ({ id, name, description, systemPrompt }: { id: string; name?: string; description?: string; systemPrompt?: string }) => {
        const agent = await this.updateAgentUseCase.execute(id as UUID, {
          name,
          description,
          systemPrompt,
        });
        return WorkspaceToolResultHelper.build('agent', 'updated', {
          id: agent?.id,
          name: agent?.name,
          navigateTo: { panel: 'AGENT_DETAIL', agentId: id },
        });
      },
    );

    this.register('delete_agent', async ({ id }: { id: string }) => {
      const agent = await this.queryAgentByIdUseCase.execute(id as UUID);
      await this.deleteAgentUseCase.execute(id as UUID);
      return WorkspaceToolResultHelper.build('agent', 'deleted', {
        id,
        name: agent?.name,
      });
    });
  }
}
