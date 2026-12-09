import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { improvementTargetVersion } from '@/server/lilka/improvements/domain/services/improvement-target-version';
import type { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { WorkspaceToolsMappers } from '../../outbound/tools/workspace-mappers';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { type ExecutionBackendEntry, ExecutionSequenceSchema } from '@/server/shared/types/execution-sequence';

type ListToolsInput = { query?: string; includeParameterSchema?: boolean; limit?: number };
type AssignableToolSummary = {
  id: string;
  name: string;
  description: string;
  group: string | null;
  parameterHints: string[];
  parametersSchema?: Record<string, unknown> | null;
};

/**
 * `agents` capability: the agent workspace logic (list/get/tool catalog/CRUD)
 * exposed to DotAgents bridge tools. Project scope is always server-supplied.
 */
@Injectable()
export class DotAgentsAgentCapabilityService {
  constructor(
    private readonly toolRegistry: ToolRegistryContract,
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly queryAgentById: QueryAgentByIdUseCase,
    private readonly queryTools: QueryToolsUseCase,
    private readonly createAgent: CreateAgentUseCase,
    private readonly updateAgent: UpdateAgentUseCase,
    private readonly deleteAgent: DeleteAgentUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  build(): Record<string, unknown> {
    return {
      get: (projectId: string | null, id: string) => this.get(projectId, id),
      list: (projectId: string | null) => this.list(projectId),
      listTools: (input: ListToolsInput) => this.listTools(input),
      create: (input: Record<string, unknown>, projectId: string | null) => this.create(input, projectId),
      update: (projectId: string | null, input: Record<string, unknown>) => this.update(projectId, input),
      delete: (projectId: string | null, id: string) => this.remove(projectId, id),
    };
  }

  private async get(projectId: string | null, id: string) {
    if (!projectId) throw new Error('Agent inspection requires an active project');
    const agent = await this.queryAgentById.execute(id as never);
    if (!agent || agent.scopeProjectId !== projectId) throw new Error('Agent does not belong to the active project');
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
  }

  private async list(projectId: string | null) {
    const agents = await this.queryAgents.execute();
    return agents
      .filter((agent) => !projectId || agent.scopeProjectId === projectId)
      .map((agent: AgentEntity) => ({ ...this.workspaceMappers.mapAgentSummary(agent), expectedVersion: improvementTargetVersion(agent.systemPrompt ?? '') }));
  }

  private async listTools({ query, includeParameterSchema = false, limit = 30 }: ListToolsInput = {}) {
    const matches = this.filterTools(await this.queryTools.execute(), query);
    const boundedLimit = Math.max(1, Math.min(Math.floor(limit), 100));
    return {
      query: query?.trim() || null,
      total: matches.length,
      returned: Math.min(matches.length, boundedLimit),
      tools: matches.slice(0, boundedLimit).map((tool) => this.mapAssignableTool(tool, includeParameterSchema)),
    };
  }

  private async create(input: Record<string, unknown>, projectId: string | null) {
    const executionSequence = input.executionSequence as ExecutionBackendEntry[] | undefined;
    const toolIds = Array.isArray(input.toolIds) ? input.toolIds.map(String) : undefined;
    const agent = await this.createAgent.execute({
      name: String(input.name ?? ''),
      description: String(input.description ?? ''),
      systemPrompt: typeof input.systemPrompt === 'string' ? input.systemPrompt : '',
      ...(typeof input.modelId === 'string' ? { modelId: input.modelId } : {}),
      ...(Array.isArray(input.fallbackModelIds) ? { fallbackModelIds: input.fallbackModelIds.map(String) } : {}),
      ...(executionSequence !== undefined ? { executionSequence: ExecutionSequenceSchema.parse(executionSequence) } : {}),
      ...(toolIds ? { toolCallPermissions: this.mapToolIdsToPermissions(toolIds) } : {}),
      ...(projectId ? { scopeType: AgentScopeType.PROJECT, scopeProjectId: projectId as never } : {}),
    });
    return { id: agent.id, name: agent.name, grantedToolCount: agent.toolCallPermissions?.length ?? 0 };
  }

  private async update(projectId: string | null, input: Record<string, unknown>) {
    const id = String(input.id ?? '');
    if (projectId) {
      const agent = await this.queryAgentById.execute(id as never);
      if (!agent || agent.scopeProjectId !== projectId) throw new Error('Agent operation denied: agent does not belong to the active project');
    }
    const executionSequence = input.executionSequence as ExecutionBackendEntry[] | undefined;
    const agent = await this.updateAgent.execute(id as never, {
      ...(typeof input.name === 'string' ? { name: input.name } : {}),
      ...(typeof input.description === 'string' ? { description: input.description } : {}),
      ...(typeof input.systemPrompt === 'string' ? { systemPrompt: input.systemPrompt } : {}),
      ...(input.modelId !== undefined ? { modelId: input.modelId as string | null } : {}),
      ...(Array.isArray(input.fallbackModelIds) ? { fallbackModelIds: input.fallbackModelIds.map(String) } : {}),
      ...(executionSequence !== undefined ? { executionSequence: ExecutionSequenceSchema.parse(executionSequence) } : {}),
    });
    return { id: agent?.id ?? null, name: agent?.name ?? null };
  }

  private async remove(projectId: string | null, id: string) {
    if (projectId) {
      const agent = await this.queryAgentById.execute(id as never);
      if (!agent || agent.scopeProjectId !== projectId) throw new Error('Agent operation denied: agent does not belong to the active project');
    }
    const agent = await this.queryAgentById.execute(id as never);
    await this.deleteAgent.execute(id as never);
    return { id, name: agent?.name ?? null };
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

  private mapAssignableTool(tool: ToolEntity, includeParameterSchema: boolean): AssignableToolSummary {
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

  private mapToolIdsToPermissions(toolIds: string[]): Array<{ kind: ToolCallPermissionKind.TOOL; toolId: never }> {
    return [...new Set(toolIds)].map((toolId) => ({ kind: ToolCallPermissionKind.TOOL, toolId: toolId as never }));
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

export const agentExecutionSequenceSchema = z.toJSONSchema(ExecutionSequenceSchema, { target: 'draft-7', io: 'input' });
