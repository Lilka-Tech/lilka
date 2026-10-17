import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { z } from 'zod';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { improvementTargetVersion } from '@/server/lilka/improvements/domain/services/improvement-target-version';
import type { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { type ExecutionBackendEntry, ExecutionSequenceSchema } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

type ListToolsInput = {
  query?: string;
  includeParameterSchema?: boolean;
  limit?: number;
};

type WorkspaceAssignableToolSummary = {
  id: string;
  name: string;
  description: string;
  group: string | null;
  parameterHints: string[];
  parametersSchema?: Record<string, unknown> | null;
};

export const AGENT_WORKSPACE_TOOL_NAMES = ['get_agent', 'list_agents', 'list_tools', 'create_agent', 'update_agent', 'delete_agent'] as const;

@Injectable()
export class AgentTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
    private readonly deleteAgentUseCase: DeleteAgentUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    const definitions: ToolDefinition[] = [
      {
        name: 'get_agent',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Inspect a project agent configuration, prompts, execution sequence and permission IDs. ACP environment values are omitted because they can contain credentials.',
        parametersSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        execute: async (input: { id: string; __activeProjectId?: string | null }) => {
          if (!input.__activeProjectId) throw new Error('Agent inspection requires an active project');
          const agent = await this.queryAgentByIdUseCase.execute(input.id as UUID);
          if (!agent || agent.scopeProjectId !== input.__activeProjectId) throw new Error('Agent does not belong to the active project');
          return {
            ...this.workspaceMappers.mapAgentSummary(agent),
            systemPrompt: agent.systemPrompt,
            defaultResponses: agent.defaultResponses,
            executionSequence: agent.executionSequence,
            modelId: agent.model?.id ?? null,
            fallbackModelIds: agent.fallbackModelIds ?? [],
            acpProviderId: agent.acpProvider?.id ?? null,
            fallbackAcpProviderIds: agent.fallbackAcpProviderIds ?? [],
            scopeType: agent.scopeType,
            scopeProjectId: agent.scopeProjectId ?? null,
            toolUseMode: agent.toolUseMode,
            skillUseMode: agent.skillUseMode,
            mcpUseMode: agent.mcpUseMode,
            toolExecutionMode: agent.toolExecutionMode,
            contextStrategy: agent.contextStrategy,
            injectSkillMarkdown: agent.injectSkillMarkdown,
            injectKnowledgeContext: agent.injectKnowledgeContext,
            injectProjectMemory: agent.injectProjectMemory,
            injectUserMemory: agent.injectUserMemory,
            knowledgeLabIds: agent.knowledgeLabIds,
            permissions: agent.toolCallPermissions?.map(({ kind, toolId, mcpId, skillId, advisorAgentId }) => ({
              kind,
              toolId,
              mcpId,
              skillId,
              advisorAgentId,
            })),
            expectedVersion: improvementTargetVersion(agent.systemPrompt ?? ''),
          };
        },
      },
      {
        name: 'list_agents',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all available agents in the workspace. ' +
          'Returns a summary including ID, name, and role description for each agent. ' +
          'Agents are specialized AI personas with unique system prompts and models. ' +
          'Use this to discover existing personas that can be integrated into agency steps or used for direct interaction.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async (input: { __activeProjectId?: string | null }) => {
          const agents = await this.queryAgentsUseCase.execute();
          return agents
            .filter((agent) => !input.__activeProjectId || agent.scopeProjectId === input.__activeProjectId)
            .map((agent: AgentEntity) => ({
              ...this.workspaceMappers.mapAgentSummary(agent),
              expectedVersion: improvementTargetVersion(agent.systemPrompt ?? ''),
            }));
        },
      },
      {
        name: 'list_tools',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List assignable operational tools that can be granted to an agent during create_agent. ' +
          'Use this before creating a specialized agent whenever the agent may need to call workspace, filesystem, shell, HTTP, git, skill, MCP-management, or other operational capabilities. ' +
          'The response includes total match count, returned count, each tool ID, canonical tool name, group, a plain-English capability description, and concise parameter hints. ' +
          'Choose only tools that are directly relevant to the agent responsibilities; avoid granting broad execution tools unless the systemPrompt explicitly constrains safe usage.',
        parametersSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description:
                'Optional search text matched against tool name, group, and description. Use focused terms like "git", "file", "skill", "mcp", "agent", or "http".',
            },
            includeParameterSchema: {
              type: 'boolean',
              description: 'When true, include the full JSON parameter schema for each matching tool. Default false keeps the result compact.',
            },
            limit: {
              type: 'number',
              description:
                'Maximum number of matching tools to return. Defaults to 30 and is capped at 100. Use a focused query instead of raising the limit when possible.',
            },
          },
        },
        execute: async ({ query, includeParameterSchema = false, limit = 30 }: ListToolsInput = {}) => {
          const tools = await this.queryToolsUseCase.execute();
          const matches = this.filterTools(tools, query);
          const boundedLimit = Math.max(1, Math.min(Math.floor(limit), 100));
          return {
            query: query?.trim() || null,
            total: matches.length,
            returned: Math.min(matches.length, boundedLimit),
            tools: matches.slice(0, boundedLimit).map((tool) => this.mapAssignableTool(tool, includeParameterSchema)),
          };
        },
      },
      {
        name: 'create_agent',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Provision a new AI agent (specialized persona). ' +
          'Each agent is defined by its systemPrompt, which dictates its expertise, behavioral constraints, and output format. ' +
          'Agents are the primary workers within agency steps. ' +
          'Use list_tools first when the new agent needs operational capabilities, then pass the selected tool IDs through toolIds so the agent is created with those permissions. ' +
          'Grant a narrow, role-appropriate tool set instead of every available tool; describe in the systemPrompt when and how the agent should use each granted capability. ' +
          'When creating an agent, provide a comprehensive systemPrompt that details: ' +
          '1. Primary role and objective. 2. Specific responsibilities. 3. Tone and communication style. 4. Strict output formatting rules. ' +
          'You can also specify a modelId to define which LLM this agent will use and fallbackModelIds for ordered retry models. Use list_models to see available options.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Administrative name for the agent (e.g., "DocumentationArchitect", "PythonDebugExpert").' },
            description: { type: 'string', description: 'Brief functional summary of the agents purpose.' },
            systemPrompt: {
              type: 'string',
              description: 'The core behavioral instructions. Define the persona, expertise, tools usage guidelines, and response structures.',
            },
            executionSequence: {
              ...z.toJSONSchema(ExecutionSequenceSchema, { target: 'draft-7', io: 'input' }),
              description: 'Canonical ordered model/ACP backends; takes precedence over legacy model fields.',
            },
            modelId: { type: 'string', description: 'The unique identifier (UUID) of the LLM model to use for this agent. Find it using list_models.' },
            fallbackModelIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Ordered fallback model UUIDs to try if the primary model hits a rate limit.',
            },
            toolIds: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Optional tool UUIDs to grant to this agent at creation time. Discover valid IDs with list_tools. Include only tools the systemPrompt explicitly authorizes the agent to use.',
            },
          },
          required: ['name', 'description', 'systemPrompt'],
        },
        execute: async ({
          name,
          description,
          systemPrompt,
          modelId,
          fallbackModelIds,
          toolIds,
          executionSequence,
          __activeProjectId,
        }: {
          name: string;
          description: string;
          systemPrompt?: string;
          modelId?: string;
          fallbackModelIds?: string[];
          toolIds?: string[];
          executionSequence?: ExecutionBackendEntry[];
          __activeProjectId?: string | null;
        }) => {
          const agent = await this.createAgentUseCase.execute({
            name,
            description,
            systemPrompt: systemPrompt || '',
            ...(modelId ? { modelId } : {}),
            ...(fallbackModelIds ? { fallbackModelIds } : {}),
            ...(executionSequence !== undefined ? { executionSequence: ExecutionSequenceSchema.parse(executionSequence) } : {}),
            ...(toolIds ? { toolCallPermissions: this.mapToolIdsToPermissions(toolIds) } : {}),
            ...(__activeProjectId ? { scopeType: AgentScopeType.PROJECT, scopeProjectId: __activeProjectId as UUID } : {}),
          });
          return WorkspaceToolResultHelper.build('agent', 'created', {
            id: agent.id,
            name: agent.name,
            extra: { grantedToolCount: agent.toolCallPermissions?.length ?? 0 },
            navigateTo: { panel: 'AGENT_DETAIL', agentId: agent.id },
          });
        },
      },
      {
        name: 'update_agent',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Update the configuration of an existing agent. ' +
          'Allows refinement of the name, description, systemPrompt, modelId, or fallbackModelIds. ' +
          'Use this to iterate on agent behavior based on execution results. ' +
          'Requires the agent ID, which can be found using list_agents.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the agent to modify.' },
            name: { type: 'string', description: 'Updated administrative name.' },
            description: { type: 'string', description: 'Updated functional summary.' },
            systemPrompt: { type: 'string', description: 'Updated behavioral instructions.' },
            executionSequence: {
              ...z.toJSONSchema(ExecutionSequenceSchema, { target: 'draft-7', io: 'input' }),
              description: 'Canonical ordered backends; takes precedence over legacy model fields. Empty selects automatic routing.',
            },
            modelId: { type: ['string', 'null'], description: 'Updated LLM model ID (UUID). Use list_models to find valid IDs.' },
            fallbackModelIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Ordered fallback model UUIDs to try if the primary model hits a rate limit.',
            },
          },
          required: ['id'],
        },
        execute: async ({
          id,
          name,
          description,
          systemPrompt,
          modelId,
          fallbackModelIds,
          executionSequence,
        }: {
          id: string;
          name?: string;
          description?: string;
          systemPrompt?: string;
          modelId?: string | null;
          fallbackModelIds?: string[];
          executionSequence?: ExecutionBackendEntry[];
        }) => {
          const agent = await this.updateAgentUseCase.execute(id as UUID, {
            name,
            description,
            systemPrompt,
            ...(modelId !== undefined ? { modelId } : {}),
            ...(fallbackModelIds !== undefined ? { fallbackModelIds } : {}),
            ...(executionSequence !== undefined ? { executionSequence: ExecutionSequenceSchema.parse(executionSequence) } : {}),
          });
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
    ];
    registerTools(
      this.toolRegistry,
      definitions.map((definition) => ({
        ...definition,
        execute: async (input, abortSignal, scope) => {
          const projectId = scope?.projectId ?? input.__activeProjectId;
          if (projectId && ['update_agent', 'delete_agent'].includes(definition.name)) {
            const agent = await this.queryAgentByIdUseCase.execute(input.id as UUID);
            if (!agent || agent.scopeProjectId !== projectId) throw new Error('Agent operation denied: agent does not belong to the active project');
          }
          return definition.execute?.(input, abortSignal, scope);
        },
      })),
    );
  }

  private filterTools(tools: ToolEntity[], query?: string): ToolEntity[] {
    const normalizedQuery = query?.trim().toLowerCase();
    if (!normalizedQuery) return this.sortTools(tools);

    return tools
      .map((tool) => ({ tool, score: this.scoreToolMatch(tool, normalizedQuery) }))
      .filter(({ score }) => score > 0)
      .sort((left, right) => right.score - left.score || left.tool.name.localeCompare(right.tool.name))
      .map(({ tool }) => tool);
  }

  private mapAssignableTool(tool: ToolEntity, includeParameterSchema: boolean): WorkspaceAssignableToolSummary {
    const registryDefinition = this.toolRegistry.get(tool.name);
    const parametersSchema = registryDefinition?.parametersSchema ?? tool.parametersSchema ?? null;
    return {
      id: tool.id,
      name: tool.name,
      description: registryDefinition?.description ?? tool.description,
      group: tool.group?.slug ?? tool.group?.name ?? tool.groupId ?? null,
      parameterHints: this.extractParameterHints(parametersSchema),
      ...(includeParameterSchema ? { parametersSchema } : {}),
    };
  }

  private extractParameterHints(parametersSchema: Record<string, unknown> | null): string[] {
    const properties = parametersSchema?.properties;
    if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return [];

    return Object.entries(properties as Record<string, unknown>).map(([name, property]) => {
      if (!property || typeof property !== 'object' || Array.isArray(property)) return name;
      const description = (property as { description?: unknown }).description;
      return typeof description === 'string' && description.length > 0 ? `${name}: ${description}` : name;
    });
  }

  private mapToolIdsToPermissions(toolIds: string[]): Array<{ kind: ToolCallPermissionKind.TOOL; toolId: UUID }> {
    return [...new Set(toolIds)].map((toolId) => ({
      kind: ToolCallPermissionKind.TOOL,
      toolId: toolId as UUID,
    }));
  }

  private sortTools(tools: ToolEntity[]): ToolEntity[] {
    return [...tools].sort((left, right) => {
      const leftGroup = left.group?.slug ?? left.group?.name ?? left.groupId ?? '';
      const rightGroup = right.group?.slug ?? right.group?.name ?? right.groupId ?? '';
      return leftGroup.localeCompare(rightGroup) || left.name.localeCompare(right.name);
    });
  }

  private scoreToolMatch(tool: ToolEntity, normalizedQuery: string): number {
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    const registryDefinition = this.toolRegistry.get(tool.name);
    const name = tool.name.toLowerCase();
    const group = [tool.group?.name, tool.group?.slug, tool.groupId].filter(Boolean).join(' ').toLowerCase();
    const description = [tool.description, registryDefinition?.description].filter(Boolean).join(' ').toLowerCase();

    return terms.reduce((score, term) => {
      if (name === term) return score + 100;
      if (name.includes(term)) return score + 50;
      if (group.includes(term)) return score + 20;
      if (description.includes(term)) return score + 10;
      return score;
    }, 0);
  }
}
