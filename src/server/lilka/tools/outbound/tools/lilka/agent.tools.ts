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
          'List all agents in the workspace. Returns id, name and description of each agent. ' +
          'Agents are AI personas with their own system prompt and model. ' +
          'Use this to find existing agents that can be reused across agency steps.',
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
          'Create a new agent (AI persona). Each agent has a specialized role defined by its systemPrompt. ' +
          'Agents are used inside agency steps to execute specific tasks. ' +
          'When creating, define a detailed systemPrompt explaining the role, response style and expected output format. ' +
          'After creation, store the returned ID so you can use it in create_step.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Descriptive agent name (e.g. "Trend Researcher", "Screenwriter")' },
            description: { type: 'string', description: 'Short description of the agent role' },
            systemPrompt: {
              type: 'string',
              description:
                'Detailed instructions for the agent. Define: role, specialty, expected output format, tone of voice, and how it should process the received input. The more detailed, the better the result.',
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
        description: 'Update an existing agent. Lets you change name, description and system prompt. Use list_agents to find the ID.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID of the agent to update' },
            name: { type: 'string', description: 'New name' },
            description: { type: 'string', description: 'New description' },
            systemPrompt: { type: 'string', description: 'New system prompt' },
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
        description: 'Delete an agent. WARNING: if the agent is assigned to steps, those steps will be left without an agent.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the agent to delete' } },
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
