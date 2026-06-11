import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const AGENT_WORKSPACE_TOOL_NAMES = ['list_agents', 'create_agent', 'update_agent', 'delete_agent'] as const;

@Injectable()
export class AgentTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly deleteAgentUseCase: DeleteAgentUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_agents',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all available agents in the workspace. ' +
          'Returns a summary including ID, name, and role description for each agent. ' +
          'Agents are specialized AI personas with unique system prompts and models. ' +
          'Use this to discover existing personas that can be integrated into agency steps or used for direct interaction.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          const agents = await this.queryAgentsUseCase.execute();
          return agents.map((agent: AgentEntity) => this.workspaceMappers.mapAgentSummary(agent));
        },
      },
      {
        name: 'create_agent',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Provision a new AI agent (specialized persona). ' +
          'Each agent is defined by its systemPrompt, which dictates its expertise, behavioral constraints, and output format. ' +
          'Agents are the primary workers within agency steps. ' +
          'When creating an agent, provide a comprehensive systemPrompt that details: ' +
          '1. Primary role and objective. 2. Specific responsibilities. 3. Tone and communication style. 4. Strict output formatting rules. ' +
          'The quality of the agents performance is directly proportional to the detail in its systemPrompt.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Administrative name for the agent (e.g., "DocumentationArchitect", "PythonDebugExpert").' },
            description: { type: 'string', description: 'Brief functional summary of the agents purpose.' },
            systemPrompt: {
              type: 'string',
              description:
                'The core behavioral instructions. Define the persona, expertise, tools usage guidelines, and response structures.',
            },
          },
          required: ['name', 'description', 'systemPrompt'],
        },
        execute: async ({ name, description, systemPrompt }: { name: string; description: string; systemPrompt?: string }) => {
          const agent = await this.createAgentUseCase.execute({ name, description, systemPrompt: systemPrompt || '' });
          return WorkspaceToolResultHelper.build('agent', 'created', {
            id: agent.id,
            name: agent.name,
            navigateTo: { panel: 'AGENT_DETAIL', agentId: agent.id },
          });
        },
      },
      {
        name: 'update_agent',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Update the configuration of an existing agent. ' +
          'Allows refinement of the name, description, or systemPrompt. ' +
          'Use this to iterate on agent behavior based on execution results. ' +
          'Requires the agent ID, which can be found using list_agents.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the agent to modify.' },
            name: { type: 'string', description: 'Updated administrative name.' },
            description: { type: 'string', description: 'Updated functional summary.' },
            systemPrompt: { type: 'string', description: 'Updated behavioral instructions.' },
          },
          required: ['id'],
        },
        execute: async ({ id, name, description, systemPrompt }: { id: string; name?: string; description?: string; systemPrompt?: string }) => {
          const agent = await this.updateAgentUseCase.execute(id as UUID, { name, description, systemPrompt });
          return WorkspaceToolResultHelper.build('agent', 'updated', {
            id: agent?.id,
            name: agent?.name,
            navigateTo: { panel: 'AGENT_DETAIL', agentId: id },
          });
        },
      },
      {
        name: 'delete_agent',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Remove an agent permanently from the workspace. ' +
          'Warning: Deleting an agent will leave any agency steps assigned to it in an unconfigured state. ' +
          'This action is irreversible.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the agent to be removed.' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          const agent = await this.queryAgentByIdUseCase.execute(id as UUID);
          await this.deleteAgentUseCase.execute(id as UUID);
          return WorkspaceToolResultHelper.build('agent', 'deleted', { id, name: agent?.name });
        },
      },
    ]);
  }
}
