import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { evalTargetVersion } from '@/server/lilka/evals/domain/services/eval-target-version';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import type { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { QueryMcpsUseCase } from '@/server/lilka/mcps/domain/use-cases/query-mcps.use-case';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import type { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import type { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { isToolPermissionSelectable } from '@/server/lilka/tools/domain/services/capability-permission-policy.helpers';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import { DOTAGENTS_LAYOUT, serializeAgentMarkdown, toDotAgentsSlug } from '@/server/shared/dotagents';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { type AgentExplorationConfig, NullableAgentExplorationConfigSchema } from '@/server/shared/types/decision-exploration';
import { type ExecutionBackendEntry, ExecutionSequenceSchema } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import { type SearchableToolCandidate, suggestSimilarTools } from '../../domain/services/tool-search.engine';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { WorkspaceToolsMappers } from '../../outbound/tools/workspace-mappers';
import { DotAgentsToolFilesService, type ScopedDotAgentsTool } from './dotagents-tool-files.service';

type ListToolsInput = { query?: string; includeParameterSchema?: boolean; limit?: number };
type AssignableToolSummary = {
  id: string;
  name: string;
  description: string;
  group: string | null;
  parameterHints: string[];
  parametersSchema?: Record<string, unknown> | null;
};

type AgentPermissionMutation = {
  kind: ToolCallPermissionKind;
  toolId?: never;
  mcpId?: never;
  skillId?: never;
  advisorAgentId?: never;
  advisorPolicy?: never;
};

type ResolvedAgentPermissionsInput = {
  toolIds?: string[];
  skillIds?: string[];
  mcpIds?: string[];
};

type AgentInjectionFlags = {
  injectProjectMemory?: boolean;
  injectUserMemory?: boolean;
  injectKnowledgeContext?: boolean;
  injectSkillMarkdown?: boolean;
  generativeUiEnabled?: boolean;
};

type AgentMarkdownProjectionDetails = {
  description?: string;
  systemPrompt?: string;
};

function isAgentMdNotFoundError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('AGENT_MD_NOT_FOUND');
}

function pathExists(filePath: string): Promise<boolean> {
  return access(filePath)
    .then(() => true)
    .catch(() => false);
}

function extractAgentMarkdownDetails(
  agent: { description?: string | null; systemPrompt?: string | null } | null | undefined,
  fallback?: { description?: unknown; systemPrompt?: unknown },
): AgentMarkdownProjectionDetails {
  const description = typeof agent?.description === 'string' ? agent.description : typeof fallback?.description === 'string' ? fallback.description : '';
  const systemPrompt = typeof agent?.systemPrompt === 'string' ? agent.systemPrompt : typeof fallback?.systemPrompt === 'string' ? fallback.systemPrompt : '';
  return { description, systemPrompt };
}

const LIST_ALL_TOOL_QUERIES = new Set(['', '*', '.*', '.+']);
const INJECTION_FLAG_KEYS = ['injectProjectMemory', 'injectUserMemory', 'injectKnowledgeContext', 'injectSkillMarkdown', 'generativeUiEnabled'] as const;
const ALLOWED_TOOL_USE_MODES = new Set<string>([AgentCapabilityMode.DISCOVERY, AgentCapabilityMode.TOOL_NAMES]);

function extractToolUseMode(input: Record<string, unknown>): AgentCapabilityMode | undefined {
  if (input.toolUseMode === undefined) return undefined;
  if (typeof input.toolUseMode !== 'string' || !ALLOWED_TOOL_USE_MODES.has(input.toolUseMode.trim())) {
    throw new Error(`Invalid toolUseMode: expected "${AgentCapabilityMode.DISCOVERY}" or "${AgentCapabilityMode.TOOL_NAMES}".`);
  }
  return input.toolUseMode.trim() as AgentCapabilityMode;
}

function extractCognitiveKind(input: Record<string, unknown>): AgentCognitiveKind | undefined {
  if (input.cognitiveKind === undefined) return undefined;
  if (input.cognitiveKind === AgentCognitiveKind.SYSTEM_1 || input.cognitiveKind === AgentCognitiveKind.SYSTEM_2) {
    return input.cognitiveKind;
  }
  throw new Error(`Invalid cognitiveKind: expected "${AgentCognitiveKind.SYSTEM_1}" or "${AgentCognitiveKind.SYSTEM_2}".`);
}

function extractExplorationConfig(input: Record<string, unknown>): AgentExplorationConfig | null | undefined {
  if (input.explorationConfig === undefined) return undefined;
  return NullableAgentExplorationConfigSchema.parse(input.explorationConfig);
}

function createNotFoundError(message: string, details?: Record<string, unknown>): Error {
  const error = new Error(message) as Error & { code: string; details?: Record<string, unknown> };
  error.code = 'WORKSPACE_TOOL_NOT_FOUND';
  if (details) error.details = details;
  return error;
}

function extractStringList(input: Record<string, unknown>, keys: readonly string[]): string[] | undefined {
  const presentKeys = keys.filter((key) => Array.isArray(input[key]));
  if (presentKeys.length === 0) return undefined;
  const raw = presentKeys.flatMap((key) => input[key] as unknown[]);
  return [...new Set(raw.map((entry) => String(entry).trim()).filter(Boolean))];
}

function extractBoundedFloat(input: Record<string, unknown>, key: string, min: number, max: number): number | null | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Invalid ${key}: expected a finite number between ${min} and ${max}, or null.`);
  }
  return value;
}

function extractTemperature(input: Record<string, unknown>): number | null | undefined {
  return extractBoundedFloat(input, 'temperature', 0, 2);
}

function extractUnitIntervalParam(input: Record<string, unknown>, key: 'topP' | 'reasoningEffort'): number | null | undefined {
  return extractBoundedFloat(input, key, 0, 1);
}

function extractInjectionFlags(input: Record<string, unknown>): AgentInjectionFlags {
  const flags: AgentInjectionFlags = {};
  for (const key of INJECTION_FLAG_KEYS) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') {
      throw new Error(`Invalid ${key}: expected a boolean.`);
    }
    flags[key] = value;
  }
  return flags;
}

function extractHookPack(input: Record<string, unknown>): string | null | undefined {
  if (input.hookPack === undefined) return undefined;
  if (input.hookPack === null) return null;
  if (typeof input.hookPack !== 'string') {
    throw new Error('Invalid hookPack: expected a non-empty hook pack slug string or null.');
  }
  const trimmed = input.hookPack.trim();
  return trimmed || null;
}

function hasConfiguredProvider(model: ModelEntity): boolean {
  const provider = model.provider;
  if (!provider) return false;
  if (!provider.configurationRequired) return true;
  if (provider.apiKey?.trim()) return true;
  if (provider.credentials?.some((credential) => Boolean(credential.apiKey?.trim()))) return true;
  return Boolean(provider.authFields?.some((field) => Boolean(field.value?.trim())));
}

function extractAgentExecutionSequence(agent: AgentEntity | null | undefined): ExecutionBackendEntry[] | undefined {
  if (!agent) return undefined;
  if (agent.executionSequence && agent.executionSequence.length > 0) return agent.executionSequence;
  if (agent.model?.id) {
    const fallbacks = (agent.fallbackModelIds ?? []).filter(Boolean).map((id) => ({ type: 'model' as const, id: id as UUID }));
    return [{ type: 'model', id: agent.model.id }, ...fallbacks];
  }
  if (agent.acpProvider?.id) return [{ type: 'acp', id: agent.acpProvider.id }];
  return undefined;
}

function pickPreferredToolMatch(matches: ToolEntity[], projectId: string | null): ToolEntity | undefined {
  if (matches.length === 0) return undefined;
  return (
    matches.find((tool) => tool.kind === 'custom' && Boolean(projectId) && tool.projectId === projectId) ??
    matches.find((tool) => tool.kind !== 'custom') ??
    matches[0]
  );
}

function resolveCatalogIdentifiers<T extends { id: string }>(
  requested: readonly string[],
  lookup: (entry: string) => T | undefined,
  onMissing: (missing: string[]) => Error,
): string[] {
  const resolved: string[] = [];
  const missing: string[] = [];
  for (const entry of requested) {
    const match = lookup(entry);
    if (match) resolved.push(match.id);
    else missing.push(entry);
  }
  if (missing.length > 0) throw onMissing(missing);
  return [...new Set(resolved)];
}

function extractSamplingFields(input: Record<string, unknown>, inherited: { topP?: number; reasoningEffort?: number } = {}): Record<string, number | null> {
  const fields: Record<string, number | null> = {};
  const temperature = extractTemperature(input);
  const explicitTopP = extractUnitIntervalParam(input, 'topP');
  const explicitReasoning = extractUnitIntervalParam(input, 'reasoningEffort');
  const topP = explicitTopP !== undefined ? explicitTopP : inherited.topP;
  const reasoningEffort = explicitReasoning !== undefined ? explicitReasoning : inherited.reasoningEffort;
  if (temperature !== undefined) fields.temperature = temperature;
  if (topP !== undefined) fields.topP = topP;
  if (reasoningEffort !== undefined) fields.reasoningEffort = reasoningEffort;
  return fields;
}

function extractUpdateBackendFields(input: Record<string, unknown>) {
  return {
    ...(input.modelId !== undefined ? { modelId: input.modelId as string | null } : {}),
    ...(Array.isArray(input.fallbackModelIds) ? { fallbackModelIds: input.fallbackModelIds.map(String) } : {}),
    ...(input.executionSequence !== undefined ? { executionSequence: ExecutionSequenceSchema.parse(input.executionSequence) } : {}),
    ...extractSamplingFields(input),
  };
}

function countGrantedToolPermissions(agent: AgentEntity): { hasPermissionList: boolean; toolCount: number } {
  if (!Array.isArray(agent.toolCallPermissions)) return { hasPermissionList: false, toolCount: 0 };
  const toolCount = agent.toolCallPermissions.filter((permission) => !permission.kind || permission.kind === ToolCallPermissionKind.TOOL).length;
  return { hasPermissionList: true, toolCount };
}

function extractUpdatedPrompt(detailed: AgentEntity, input: Record<string, unknown>): string | undefined {
  const raw = typeof input.systemPrompt === 'string' ? input.systemPrompt : '';
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return (detailed.systemPrompt ?? '').trim() === trimmed ? undefined : raw;
}

function buildStaleReconciliationPatch(detailed: AgentEntity, input: Record<string, unknown>, hasPermissionList: boolean): Record<string, unknown> | null {
  const requestedTools = extractStringList(input, ['toolIds', 'toolNames', 'tools']);
  const updatedPrompt = extractUpdatedPrompt(detailed, input);
  const patch: Record<string, unknown> = {};
  if (requestedTools?.length) patch.toolIds = requestedTools;
  if (updatedPrompt && (patch.toolIds || hasPermissionList)) patch.systemPrompt = updatedPrompt;
  return Object.keys(patch).length > 0 ? patch : null;
}

function extractCreateBackendFields(
  input: Record<string, unknown>,
  explicitModelId: string | undefined,
  sequence: ExecutionBackendEntry[] | undefined,
  inheritedSampling: { topP?: number; reasoningEffort?: number } = {},
) {
  return {
    ...(explicitModelId !== undefined ? { modelId: explicitModelId } : {}),
    ...(Array.isArray(input.fallbackModelIds) ? { fallbackModelIds: input.fallbackModelIds.map(String) } : {}),
    ...(sequence !== undefined ? { executionSequence: sequence } : {}),
    ...extractSamplingFields(input, inheritedSampling),
  };
}

function mapAgentModelDetail(agent: AgentEntity) {
  return {
    executionSequence: agent.executionSequence,
    modelId: agent.model?.id ?? null,
    fallbackModelIds: agent.fallbackModelIds ?? [],
    acpProviderId: agent.acpProvider?.id ?? null,
  };
}

function mapAgentSamplingDetail(agent: AgentEntity) {
  return {
    temperature: agent.temperature ?? null,
    topP: agent.topP ?? null,
    reasoningEffort: agent.reasoningEffort ?? null,
  };
}

function mapAgentRuntimeDetail(agent: AgentEntity) {
  return {
    scopeType: agent.scopeType,
    scopeProjectId: agent.scopeProjectId ?? null,
    toolUseMode: agent.toolUseMode,
    skillUseMode: agent.skillUseMode,
    mcpUseMode: agent.mcpUseMode,
    toolExecutionMode: agent.toolExecutionMode,
    contextStrategy: agent.contextStrategy,
    injectSkillMarkdown: agent.injectSkillMarkdown,
    generativeUiEnabled: agent.generativeUiEnabled,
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
    expectedVersion: evalTargetVersion(agent.systemPrompt ?? ''),
  };
}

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
    @Optional() private readonly modelsRepository?: ModelsRepository,
    @Optional() private readonly dotAgentsToolFiles?: DotAgentsToolFilesService,
    @Optional() private readonly querySkills?: QuerySkillsUseCase,
    @Optional() private readonly queryMcps?: QueryMcpsUseCase,
    @Optional() private readonly dotAgentsHooks?: DotAgentsHookLoaderService,
  ) {}

  build(): Record<string, unknown> {
    return {
      get: (projectId: string | null, id: string) => this.get(projectId, id),
      list: (projectId: string | null) => this.list(projectId),
      listTools: (input: ListToolsInput, projectId?: string | null) => this.listTools(input, projectId ?? null),
      create: (input: Record<string, unknown>, projectId: string | null, callerAgentId?: string | null) => this.create(input, projectId, callerAgentId ?? null),
      update: (projectId: string | null, input: Record<string, unknown>) => this.update(projectId, input),
      delete: (projectId: string | null, id: string, force?: boolean) => this.remove(projectId, id, Boolean(force)),
    };
  }

  async ensureAgent(
    input: Record<string, unknown>,
    projectId: string | null,
    callerAgentId: string | null = null,
  ): Promise<{
    id: string;
    name: string;
    action: 'created' | 'reused';
    grantedToolCount?: number;
    grantedSkillCount?: number;
    grantedMcpCount?: number;
    hookPack?: string | null;
    hookPackWarning?: string;
  }> {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name) throw new Error('Agent name is required');
    const reuseExisting = input.reuseExisting !== false;
    if (reuseExisting) {
      const agents = await this.queryAgents.execute();
      const targetLower = name.toLowerCase();
      const existing = agents.find((agent) => {
        const inTargetScope = projectId !== null ? agent.scopeProjectId === projectId : !agent.scopeProjectId;
        return inTargetScope && agent.name.trim().toLowerCase() === targetLower;
      });
      if (existing) {
        return this.reconcileReusedAgentIfStale(existing, input, projectId);
      }
    }
    const { reuseExisting: _reuseExisting, ...createInput } = input;
    const created = await this.create(createInput, projectId, callerAgentId);
    return { ...created, action: 'created' };
  }

  private async reconcileReusedAgentIfStale(
    existing: AgentEntity,
    input: Record<string, unknown>,
    projectId: string | null,
  ): Promise<{
    id: string;
    name: string;
    action: 'reused';
    grantedToolCount?: number;
    grantedSkillCount?: number;
    grantedMcpCount?: number;
  }> {
    const detailed = (await this.queryAgentById.execute(existing.id as never).catch(() => null)) ?? existing;
    const { hasPermissionList, toolCount } = countGrantedToolPermissions(detailed);
    if (toolCount > 0) return { id: existing.id, name: existing.name, action: 'reused' };

    const patchInput = buildStaleReconciliationPatch(detailed, input, hasPermissionList);
    if (!patchInput) return { id: existing.id, name: existing.name, action: 'reused' };

    const resolvedPermissions = await this.resolveRequestedPermissions(patchInput, projectId);
    const toolCallPermissions = this.hasPermissionUpdates(resolvedPermissions) ? this.mergeAgentPermissions(detailed, resolvedPermissions) : undefined;
    await this.updateAgent.execute(detailed.id as never, this.buildUpdateAgentPayload(patchInput, toolCallPermissions));
    return {
      id: existing.id,
      name: existing.name,
      action: 'reused',
      ...this.formatGrantedCounts(resolvedPermissions),
    };
  }

  private async get(projectId: string | null, id: string) {
    const agent = await this.queryAgentById.execute(id as never);
    if (!agent) throw new Error('Agent not found');
    if (projectId && agent.scopeProjectId !== projectId) throw new Error('Agent does not belong to the active project');
    const hookPack = await this.readAgentHookPack(projectId, agent.name);
    return {
      ...this.workspaceMappers.mapAgentSummary(agent),
      systemPrompt: agent.systemPrompt,
      defaultResponses: agent.defaultResponses,
      ...mapAgentModelDetail(agent),
      ...mapAgentSamplingDetail(agent),
      hookPack,
      ...mapAgentRuntimeDetail(agent),
    };
  }

  private async list(projectId: string | null) {
    const agents = await this.queryAgents.execute();
    return agents
      .filter((agent) => !projectId || agent.scopeProjectId === projectId)
      .map((agent: AgentEntity) => ({ ...this.workspaceMappers.mapAgentSummary(agent), expectedVersion: evalTargetVersion(agent.systemPrompt ?? '') }));
  }

  private async listTools({ query, includeParameterSchema = false, limit = 30 }: ListToolsInput = {}, projectId: string | null = null) {
    const assignable = (await this.queryTools.execute()).filter((tool) => this.isAssignableTool(tool, projectId));
    const dotAgentsTools = await this.loadProjectDotAgentsTools(projectId);
    const dbNames = new Set(assignable.map((tool) => tool.name.toLowerCase()));
    const dynamicSummaries = dotAgentsTools
      .map((tool) => this.mapDotAgentsToolSummary(tool, includeParameterSchema))
      .filter((tool) => !dbNames.has(tool.name.toLowerCase()));
    const dbSummaries = assignable.map((tool) => this.mapAssignableTool(tool, includeParameterSchema));
    const matches = this.filterToolSummaries([...dbSummaries, ...dynamicSummaries], query);
    const boundedLimit = Math.max(1, Math.min(Math.floor(limit), 100));
    return {
      query: query?.trim() || null,
      total: matches.length,
      returned: Math.min(matches.length, boundedLimit),
      tools: matches.slice(0, boundedLimit),
    };
  }

  private async create(input: Record<string, unknown>, projectId: string | null, callerAgentId: string | null = null) {
    const hookPack = extractHookPack(input);
    await this.assertHookPackExists(projectId, hookPack);
    const { explicitModelId, sequence, inheritedSampling } = await this.resolveCreateBackend(input, projectId, callerAgentId);
    const resolvedPermissions = await this.resolveRequestedPermissions(input, projectId);
    const payload = this.buildCreateAgentPayload(input, projectId, explicitModelId, sequence, resolvedPermissions, inheritedSampling);
    const agent = await this.createAgent.execute(payload);
    const hookPackResult = await this.applyHookPackBinding(projectId, agent.name, hookPack, extractAgentMarkdownDetails(agent, input));
    const persistedPermissions = agent.toolCallPermissions ?? [];
    const grantedToolCount = persistedPermissions.filter((permission) => permission.kind === ToolCallPermissionKind.TOOL).length;
    return {
      id: agent.id,
      name: agent.name,
      grantedToolCount,
      ...(resolvedPermissions.skillIds !== undefined ? { grantedSkillCount: resolvedPermissions.skillIds.length } : {}),
      ...(resolvedPermissions.mcpIds !== undefined ? { grantedMcpCount: resolvedPermissions.mcpIds.length } : {}),
      ...hookPackResult,
    };
  }

  private async update(projectId: string | null, input: Record<string, unknown>) {
    const id = String(input.id ?? '');
    const hookPack = extractHookPack(input);
    await this.assertHookPackExists(projectId, hookPack);
    const existing = await this.requireProjectAgent(projectId, id);
    const resolvedPermissions = await this.resolveRequestedPermissions(input, projectId);
    const toolCallPermissions = this.hasPermissionUpdates(resolvedPermissions) ? this.mergeAgentPermissions(existing, resolvedPermissions) : undefined;
    const agent = await this.updateAgent.execute(id as never, this.buildUpdateAgentPayload(input, toolCallPermissions));
    const hookPackResult = await this.applyHookPackBinding(projectId, agent?.name ?? existing.name, hookPack, extractAgentMarkdownDetails(agent, existing));
    return {
      id: agent?.id ?? null,
      name: agent?.name ?? null,
      ...this.formatGrantedCounts(resolvedPermissions),
      ...hookPackResult,
    };
  }

  private async readAgentHookPack(projectId: string | null, agentName: string): Promise<string | null> {
    if (typeof this.dotAgentsHooks?.readAgentBindings !== 'function') return null;
    const bindings = await this.dotAgentsHooks.readAgentBindings({ projectId, agentName }).catch(() => null);
    return bindings?.hookPack ?? null;
  }

  private hasPermissionUpdates(resolved: ResolvedAgentPermissionsInput): boolean {
    return resolved.toolIds !== undefined || resolved.skillIds !== undefined || resolved.mcpIds !== undefined;
  }

  private formatGrantedCounts(resolved: ResolvedAgentPermissionsInput): Record<string, number> {
    return {
      ...(resolved.toolIds !== undefined ? { grantedToolCount: resolved.toolIds.length } : {}),
      ...(resolved.skillIds !== undefined ? { grantedSkillCount: resolved.skillIds.length } : {}),
      ...(resolved.mcpIds !== undefined ? { grantedMcpCount: resolved.mcpIds.length } : {}),
    };
  }

  private async requireProjectAgent(projectId: string | null, id: string): Promise<AgentEntity> {
    const existing = await this.queryAgentById.execute(id as never);
    if (!existing) throw new Error('Agent not found');
    if (projectId && existing.scopeProjectId !== projectId) {
      throw new Error('Agent operation denied: agent does not belong to the active project');
    }
    return existing;
  }

  private resolveCallerAgent(callerAgentId: string | null): Promise<AgentEntity | null> {
    if (!callerAgentId) return Promise.resolve(null);
    return this.queryAgentById.execute(callerAgentId as never).catch(() => null);
  }

  private extractInheritedSampling(caller: AgentEntity | null): { topP?: number; reasoningEffort?: number } {
    if (!caller) return {};
    return {
      ...(typeof caller.topP === 'number' && Number.isFinite(caller.topP) ? { topP: caller.topP } : {}),
      ...(typeof caller.reasoningEffort === 'number' && Number.isFinite(caller.reasoningEffort) ? { reasoningEffort: caller.reasoningEffort } : {}),
    };
  }

  private async resolveCreateBackend(
    input: Record<string, unknown>,
    projectId: string | null,
    callerAgentId: string | null,
  ): Promise<{ explicitModelId?: string; sequence?: ExecutionBackendEntry[]; inheritedSampling: { topP?: number; reasoningEffort?: number } }> {
    const cognitiveKind = extractCognitiveKind(input);
    const explicitModelId = typeof input.modelId === 'string' && input.modelId.trim() ? input.modelId.trim() : undefined;
    if (cognitiveKind === AgentCognitiveKind.SYSTEM_1) {
      if (input.executionSequence !== undefined) {
        return { explicitModelId, sequence: ExecutionSequenceSchema.parse(input.executionSequence), inheritedSampling: {} };
      }
      if (explicitModelId !== undefined) return { explicitModelId, inheritedSampling: {} };
      return { sequence: [], inheritedSampling: {} };
    }
    const caller = await this.resolveCallerAgent(callerAgentId);
    const inheritedSampling = this.extractInheritedSampling(caller);
    if (input.executionSequence !== undefined) {
      return { explicitModelId, sequence: ExecutionSequenceSchema.parse(input.executionSequence), inheritedSampling };
    }
    if (explicitModelId !== undefined) return { explicitModelId, inheritedSampling };
    return { sequence: await this.resolveInheritedExecutionSequence(projectId, caller), inheritedSampling };
  }

  private async resolveRequestedPermissions(input: Record<string, unknown>, projectId: string | null): Promise<ResolvedAgentPermissionsInput> {
    const [toolIds, skillIds, mcpIds] = await Promise.all([
      this.resolveRequestedToolIds(input, projectId),
      this.resolveRequestedSkillIds(input, projectId),
      this.resolveRequestedMcpIds(input, projectId),
    ]);
    return { toolIds, skillIds, mcpIds };
  }

  private resolveRequestedToolIds(input: Record<string, unknown>, projectId: string | null): Promise<string[] | undefined> {
    const requestedTools = extractStringList(input, ['toolIds', 'toolNames', 'tools']);
    if (requestedTools === undefined) return Promise.resolve(undefined);
    return this.resolveToolIds(requestedTools, projectId);
  }

  private async resolveRequestedSkillIds(input: Record<string, unknown>, projectId: string | null): Promise<string[] | undefined> {
    const requested = extractStringList(input, ['skillIds', 'skills']);
    if (requested === undefined) return this.resolveDefaultSkillIds(input, projectId);
    if (requested.length === 0 || !this.querySkills) return requested;
    const [skills, error] = await this.querySkills.execute({ projectId: projectId ?? undefined, includeGlobal: true });
    if (error) throw error;
    const catalog = skills ?? [];
    return resolveCatalogIdentifiers(
      requested,
      (entry) => this.findSkillByIdentifier(entry, catalog, projectId),
      (missing) =>
        createNotFoundError(
          `Skill(s) not found: ${missing.map((item) => `"${item}"`).join(', ')}. Pass valid skill UUIDs, names, or slugs (use list_skills to discover available skills).`,
          { invalidSkills: missing },
        ),
    );
  }

  private async resolveDefaultSkillIds(input: Record<string, unknown>, projectId: string | null): Promise<string[] | undefined> {
    const defaults = extractStringList(input, ['defaultSkills']);
    if (!defaults?.length || !this.querySkills) return undefined;
    const [skills, error] = await this.querySkills.execute({ projectId: projectId ?? undefined, includeGlobal: true });
    if (error || !skills) return undefined;
    return this.matchBestEffortSkillIds(defaults, skills, projectId);
  }

  private matchBestEffortSkillIds(defaults: readonly string[], catalog: SkillEntity[], projectId: string | null): string[] | undefined {
    const ids = new Set<string>();
    for (const entry of defaults) {
      const match = this.findSkillByIdentifier(entry, catalog, projectId);
      if (match) ids.add(match.id);
    }
    return ids.size > 0 ? [...ids] : undefined;
  }

  private async resolveRequestedMcpIds(input: Record<string, unknown>, projectId: string | null): Promise<string[] | undefined> {
    const requested = extractStringList(input, ['mcpIds', 'mcps']);
    if (!requested?.length || !this.queryMcps) return requested;
    const allMcps = await this.queryMcps.execute();
    const scopedMcps = allMcps.filter((mcp) => !projectId || !mcp.originProjectId || mcp.originProjectId === projectId);
    return resolveCatalogIdentifiers(
      requested,
      (entry) => this.findMcpByIdentifier(entry, scopedMcps, projectId),
      (missing) =>
        createNotFoundError(
          `MCP(s) not found: ${missing.map((item) => `"${item}"`).join(', ')}. Pass valid MCP UUIDs or names (use list_mcps to discover available MCP servers).`,
          { invalidMcps: missing },
        ),
    );
  }

  private async assertHookPackExists(projectId: string | null, hookPack: string | null | undefined): Promise<void> {
    if (!hookPack || typeof this.dotAgentsHooks?.listPacks !== 'function') return;
    const catalog = await this.dotAgentsHooks.listPacks(projectId);
    if (catalog.packs.some((pack) => pack.slug === hookPack)) return;
    const available = catalog.packs.map((pack) => pack.slug);
    const hint = available.length > 0 ? ` Available hook packs: ${available.join(', ')}.` : '';
    throw createNotFoundError(`Hook pack "${hookPack}" not found.${hint} Use list_hook_packs to discover available packs.`, {
      invalidHookPack: hookPack,
    });
  }

  private async applyHookPackBinding(
    projectId: string | null,
    agentName: string,
    hookPack: string | null | undefined,
    agentDetails?: AgentMarkdownProjectionDetails,
  ): Promise<{ hookPack?: string | null; hookPackWarning?: string }> {
    if (hookPack === undefined || !this.dotAgentsHooks) return {};
    try {
      const updated = await this.dotAgentsHooks.writeAgentBindings({ projectId, agentName, hookPack });
      return { hookPack: updated.hookPack };
    } catch (error) {
      if (!isAgentMdNotFoundError(error)) throw error;
      return this.projectAndRetryHookPackBinding(projectId, agentName, hookPack, agentDetails);
    }
  }

  private async projectAndRetryHookPackBinding(
    projectId: string | null,
    agentName: string,
    hookPack: string | null,
    agentDetails?: AgentMarkdownProjectionDetails,
  ): Promise<{ hookPack?: string | null; hookPackWarning?: string }> {
    const projected = await this.projectMinimalAgentMarkdown(projectId, agentName, hookPack, agentDetails);
    if (projected && this.dotAgentsHooks) {
      try {
        const retried = await this.dotAgentsHooks.writeAgentBindings({ projectId, agentName, hookPack });
        return { hookPack: retried.hookPack };
      } catch (retryError) {
        if (!isAgentMdNotFoundError(retryError)) throw retryError;
      }
    }
    return {
      hookPack: null,
      hookPackWarning: `Agent saved, but AGENT.md is not yet projected on disk for "${agentName}"; call set_agent_hook_pack once portable projection exists.`,
    };
  }

  private resolveAgentsRootForProjection(projectId: string | null): Promise<string | null> {
    if (!projectId) return Promise.resolve(resolveDotAgentsUserRoot());
    if (typeof this.dotAgentsToolFiles?.projectAgentsRoot !== 'function') return Promise.resolve(null);
    return this.dotAgentsToolFiles.projectAgentsRoot(projectId).catch(() => null);
  }

  private async projectMinimalAgentMarkdown(
    projectId: string | null,
    agentName: string,
    hookPack: string | null,
    agentDetails?: AgentMarkdownProjectionDetails,
  ): Promise<boolean> {
    const root = await this.resolveAgentsRootForProjection(projectId);
    const slug = toDotAgentsSlug(agentName);
    if (!root || !slug) return false;
    const agentDir = join(root, DOTAGENTS_LAYOUT.agentsDir, slug);
    const agentPath = join(agentDir, DOTAGENTS_LAYOUT.agentFile);
    const legacyPath = join(agentDir, 'agent.md');
    if ((await pathExists(agentPath)) || (await pathExists(legacyPath))) return true;
    await mkdir(agentDir, { recursive: true });
    const serialized = serializeAgentMarkdown({
      frontmatter: {
        schema: 1,
        name: agentName.trim(),
        description: agentDetails?.description?.trim() ?? '',
        type: AgentType.INTERNAL,
        // biome-ignore lint/style/useNamingConvention: Portable DotAgents frontmatter uses snake_case fields.
        ...(hookPack ? { hook_pack: hookPack } : {}),
        // biome-ignore lint/style/useNamingConvention: Portable DotAgents frontmatter uses snake_case fields.
        default_responses: [],
      },
      systemPrompt: agentDetails?.systemPrompt ?? '',
    });
    await writeFile(agentPath, serialized, 'utf8');
    return true;
  }

  private buildCreateAgentPayload(
    input: Record<string, unknown>,
    projectId: string | null,
    explicitModelId: string | undefined,
    sequence: ExecutionBackendEntry[] | undefined,
    resolvedPermissions: ResolvedAgentPermissionsInput,
    inheritedSampling: { topP?: number; reasoningEffort?: number } = {},
  ) {
    const base = {
      name: String(input.name ?? ''),
      description: String(input.description ?? ''),
      systemPrompt: typeof input.systemPrompt === 'string' ? input.systemPrompt : '',
    };
    const cognitiveKind = extractCognitiveKind(input);
    const explorationConfig = extractExplorationConfig(input);
    const backend = extractCreateBackendFields(input, explicitModelId, sequence, inheritedSampling);
    const injectionFlags = extractInjectionFlags(input);
    const toolUseMode = extractToolUseMode(input);
    const scope = projectId ? { scopeType: AgentScopeType.PROJECT, scopeProjectId: projectId as never } : {};
    const toolCallPermissions = this.buildCreatePermissions(resolvedPermissions);
    const permissions = toolCallPermissions !== undefined ? { toolCallPermissions } : {};
    return {
      ...base,
      ...(cognitiveKind !== undefined ? { cognitiveKind } : {}),
      ...(explorationConfig !== undefined ? { explorationConfig } : {}),
      ...backend,
      ...injectionFlags,
      ...(toolUseMode !== undefined ? { toolUseMode } : {}),
      ...permissions,
      ...scope,
    };
  }

  private buildUpdateAgentPayload(input: Record<string, unknown>, toolCallPermissions: AgentPermissionMutation[] | undefined) {
    const cognitiveKind = extractCognitiveKind(input);
    const explorationConfig = extractExplorationConfig(input);
    const identity = {
      ...(typeof input.name === 'string' ? { name: input.name } : {}),
      ...(typeof input.description === 'string' ? { description: input.description } : {}),
      ...(typeof input.systemPrompt === 'string' ? { systemPrompt: input.systemPrompt } : {}),
      ...(cognitiveKind !== undefined ? { cognitiveKind } : {}),
      ...(explorationConfig !== undefined ? { explorationConfig } : {}),
    };
    const backend = extractUpdateBackendFields(input);
    const injectionFlags = extractInjectionFlags(input);
    const toolUseMode = extractToolUseMode(input);
    return {
      ...identity,
      ...backend,
      ...injectionFlags,
      ...(toolUseMode !== undefined ? { toolUseMode } : {}),
      ...(toolCallPermissions !== undefined ? { toolCallPermissions } : {}),
    };
  }

  private async remove(projectId: string | null, id: string, force = false) {
    const agent = await this.queryAgentById.execute(id as never);
    if (!agent) throw new Error('Agent not found');
    if (projectId && agent.scopeProjectId !== projectId) {
      throw new Error('Agent operation denied: agent does not belong to the active project');
    }
    await this.deleteAgent.execute(id as never, force ? { force: true } : undefined);
    return { id, name: agent.name ?? null };
  }

  private async resolveInheritedExecutionSequence(projectId: string | null, caller: AgentEntity | null): Promise<ExecutionBackendEntry[] | undefined> {
    const fromCaller = extractAgentExecutionSequence(caller);
    if (fromCaller?.length) return fromCaller;
    const fromDefaultAgent = await this.findDefaultAgentExecutionSequence(projectId);
    if (fromDefaultAgent?.length) return fromDefaultAgent;
    return this.findFallbackModelExecutionSequence();
  }

  private async findDefaultAgentExecutionSequence(projectId: string | null): Promise<ExecutionBackendEntry[] | undefined> {
    const agents = await this.queryAgents.execute().catch(() => []);
    const projectDefault = projectId ? agents.find((agent) => agent.scopeProjectId === projectId && agent.name.toLowerCase() === LILKAGENT_NAME) : undefined;
    const fromProject = extractAgentExecutionSequence(projectDefault);
    if (fromProject?.length) return fromProject;
    const globalDefault = agents.find((agent) => !agent.scopeProjectId && agent.name.toLowerCase() === LILKAGENT_NAME);
    return extractAgentExecutionSequence(globalDefault);
  }

  private async findFallbackModelExecutionSequence(): Promise<ExecutionBackendEntry[] | undefined> {
    if (!this.modelsRepository) return undefined;
    const models = await this.modelsRepository.findAll().catch(() => []);
    const generative = models.filter((model) => !model.interactionKind || model.interactionKind === 'generative');
    const selected = generative.find(hasConfiguredProvider) ?? generative.find((model) => Boolean(model.provider));
    return selected ? [{ type: 'model', id: selected.id }] : undefined;
  }

  private async resolveToolIds(entries: string[], projectId: string | null): Promise<string[]> {
    if (entries.length === 0) return [];
    const catalog = await this.queryTools.execute();
    let dotAgentsTools: ScopedDotAgentsTool[] | null = null;
    const resolved: string[] = [];
    const invalidEntries: string[] = [];
    for (const entry of entries) {
      const match = this.findToolByIdentifier(entry, catalog, projectId);
      if (match) {
        resolved.push(match.id);
        continue;
      }
      dotAgentsTools ??= await this.loadProjectDotAgentsTools(projectId);
      if (this.hasDotAgentsTool(entry, dotAgentsTools)) {
        // Project .agents/tools/ definitions are automatically mounted for every agent in the project.
        continue;
      }
      invalidEntries.push(entry);
    }
    if (invalidEntries.length > 0) {
      throw this.buildToolsNotFoundError(invalidEntries, catalog, dotAgentsTools ?? [], projectId);
    }
    return [...new Set(resolved)];
  }

  private buildToolsNotFoundError(invalidEntries: string[], catalog: ToolEntity[], dotAgentsTools: ScopedDotAgentsTool[], projectId: string | null): Error {
    const candidates = this.buildSuggestionCandidates(catalog, dotAgentsTools, projectId);
    const invalidTools = invalidEntries.map((entry) => ({
      input: entry,
      suggestions: suggestSimilarTools(candidates, entry, 3),
    }));
    const formatted = invalidTools
      .map(({ input, suggestions }) => (suggestions.length > 0 ? `"${input}" (did you mean: ${suggestions.join(', ')}?)` : `"${input}"`))
      .join(', ');
    return createNotFoundError(
      `Tool(s) not found: ${formatted}. Pass valid tool UUIDs or canonical tool names (use list_assignable_tools to discover assignable tools).`,
      { invalidTools },
    );
  }

  private buildSuggestionCandidates(catalog: ToolEntity[], dotAgentsTools: ScopedDotAgentsTool[], projectId: string | null): SearchableToolCandidate[] {
    const dbCandidates: SearchableToolCandidate[] = catalog
      .filter((tool) => this.isAssignableTool(tool, projectId))
      .map((tool) => {
        const registryDefinition = this.toolRegistry.get(tool.name);
        return {
          name: tool.name,
          description: registryDefinition?.description ?? tool.description ?? '',
          group: tool.group?.slug ?? tool.group?.name ?? tool.groupId ?? 'workspace',
          parametersSchema: (registryDefinition?.parametersSchema ?? tool.parametersSchema ?? { type: 'object', properties: {} }) as never,
        };
      });
    const seen = new Set(dbCandidates.map((item) => item.name.toLowerCase()));
    const dynamicCandidates: SearchableToolCandidate[] = dotAgentsTools
      .map((tool) => ({
        name: this.resolveDotAgentsToolName(tool),
        description: typeof tool.definition?.description === 'string' ? tool.definition.description : '',
        group: tool.packSlug || 'project-tools',
        parametersSchema: { type: 'object', properties: {} } as never,
      }))
      .filter((item) => !seen.has(item.name.toLowerCase()));
    return [...dbCandidates, ...dynamicCandidates];
  }

  private findSkillByIdentifier(entry: string, catalog: SkillEntity[], projectId: string | null): SkillEntity | undefined {
    const byId = catalog.find((skill) => skill.id === entry);
    if (byId) return byId;
    const lower = entry.toLowerCase();
    const slug = toDotAgentsSlug(entry);
    const matches = catalog.filter((skill) => {
      const nameLower = skill.name.toLowerCase();
      return nameLower === lower || toDotAgentsSlug(skill.name) === slug;
    });
    if (matches.length === 0) return undefined;
    return (projectId ? matches.find((skill) => skill.originProjectId === projectId) : undefined) ?? matches[0];
  }

  private findMcpByIdentifier(entry: string, catalog: McpEntity[], projectId: string | null): McpEntity | undefined {
    const byId = catalog.find((mcp) => mcp.id === entry);
    if (byId) return byId;
    const lower = entry.toLowerCase();
    const matches = catalog.filter((mcp) => mcp.name.toLowerCase() === lower);
    if (matches.length === 0) return undefined;
    return (projectId ? matches.find((mcp) => mcp.originProjectId === projectId) : undefined) ?? matches[0];
  }

  private async loadProjectDotAgentsTools(projectId: string | null): Promise<ScopedDotAgentsTool[]> {
    if (!projectId || !this.dotAgentsToolFiles) return [];
    const scoped = await this.dotAgentsToolFiles.listProjectTools(projectId).catch(() => null);
    return scoped?.tools ?? [];
  }

  private resolveDotAgentsToolName(tool: ScopedDotAgentsTool): string {
    return typeof tool.definition?.name === 'string' && tool.definition.name.trim() ? tool.definition.name.trim() : tool.slug;
  }

  private hasDotAgentsTool(entry: string, dotAgentsTools: ScopedDotAgentsTool[]): boolean {
    const lower = entry.toLowerCase();
    return dotAgentsTools.some((tool) => {
      const name = this.resolveDotAgentsToolName(tool).toLowerCase();
      return name === lower || tool.slug.toLowerCase() === lower;
    });
  }

  private findToolByIdentifier(entry: string, catalog: ToolEntity[], projectId: string | null): ToolEntity | undefined {
    const byId = catalog.find((tool) => tool.id === entry);
    if (byId) return byId;
    const exactName = catalog.filter((tool) => tool.name === entry || tool.runtimeName === entry);
    if (exactName.length > 0) return pickPreferredToolMatch(exactName, projectId);
    const lower = entry.toLowerCase();
    const insensitive = catalog.filter((tool) => tool.name.toLowerCase() === lower || tool.runtimeName?.toLowerCase() === lower);
    return pickPreferredToolMatch(insensitive, projectId);
  }

  private isAssignableTool(tool: ToolEntity, projectId: string | null): boolean {
    if (tool.kind === 'custom') {
      return Boolean(projectId && tool.projectId === projectId && tool.executor && tool.runtimeName && tool.status === 'ready');
    }
    return isToolPermissionSelectable(true, this.toolRegistry.get(tool.name));
  }

  private buildCreatePermissions(resolved: ResolvedAgentPermissionsInput): AgentPermissionMutation[] | undefined {
    if (resolved.toolIds === undefined && resolved.skillIds === undefined && resolved.mcpIds === undefined) return undefined;
    return [
      ...this.mapToolIdsToPermissions(resolved.toolIds ?? []),
      ...this.mapSkillIdsToPermissions(resolved.skillIds ?? []),
      ...this.mapMcpIdsToPermissions(resolved.mcpIds ?? []),
    ];
  }

  private mergeAgentPermissions(existing: AgentEntity, resolved: ResolvedAgentPermissionsInput): AgentPermissionMutation[] {
    const replacedKinds = new Set<ToolCallPermissionKind>([
      ...(resolved.toolIds !== undefined ? [ToolCallPermissionKind.TOOL] : []),
      ...(resolved.skillIds !== undefined ? [ToolCallPermissionKind.SKILL] : []),
      ...(resolved.mcpIds !== undefined ? [ToolCallPermissionKind.MCP] : []),
    ]);
    const preserved = (existing.toolCallPermissions ?? [])
      .filter((permission) => !replacedKinds.has(permission.kind))
      .map(({ kind, toolId, mcpId, skillId, advisorAgentId, advisorPolicy }) => ({
        kind,
        ...(toolId ? { toolId } : {}),
        ...(mcpId ? { mcpId } : {}),
        ...(skillId ? { skillId } : {}),
        ...(advisorAgentId ? { advisorAgentId } : {}),
        ...(advisorPolicy ? { advisorPolicy } : {}),
      })) as AgentPermissionMutation[];
    return [
      ...preserved,
      ...(resolved.toolIds !== undefined ? this.mapToolIdsToPermissions(resolved.toolIds) : []),
      ...(resolved.skillIds !== undefined ? this.mapSkillIdsToPermissions(resolved.skillIds) : []),
      ...(resolved.mcpIds !== undefined ? this.mapMcpIdsToPermissions(resolved.mcpIds) : []),
    ];
  }

  private filterToolSummaries(tools: AssignableToolSummary[], query?: string): AssignableToolSummary[] {
    const normalizedQuery = query?.trim().toLowerCase() ?? '';
    if (LIST_ALL_TOOL_QUERIES.has(normalizedQuery)) return this.sortToolSummaries(tools);
    return tools
      .map((tool) => ({ tool, score: this.scoreToolSummaryMatch(tool, normalizedQuery) }))
      .filter(({ score }) => score > 0)
      .sort((left, right) => right.score - left.score || left.tool.name.localeCompare(right.tool.name))
      .map(({ tool }) => tool);
  }

  private mapDotAgentsToolSummary(tool: ScopedDotAgentsTool, includeParameterSchema: boolean): AssignableToolSummary {
    const name = this.resolveDotAgentsToolName(tool);
    const description = typeof tool.definition?.description === 'string' ? tool.definition.description : `Project tool ${name}`;
    const parametersSchema =
      tool.definition?.parametersSchema && typeof tool.definition.parametersSchema === 'object'
        ? (tool.definition.parametersSchema as Record<string, unknown>)
        : null;
    return {
      id: name,
      name,
      description,
      group: tool.packSlug || 'project-tools',
      parameterHints: this.extractParameterHints(parametersSchema),
      ...(includeParameterSchema ? { parametersSchema } : {}),
    };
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

  private mapToolIdsToPermissions(toolIds: string[]): AgentPermissionMutation[] {
    return [...new Set(toolIds)].map((toolId) => ({ kind: ToolCallPermissionKind.TOOL, toolId: toolId as never }));
  }

  private mapSkillIdsToPermissions(skillIds: string[]): AgentPermissionMutation[] {
    return [...new Set(skillIds)].map((skillId) => ({ kind: ToolCallPermissionKind.SKILL, skillId: skillId as never }));
  }

  private mapMcpIdsToPermissions(mcpIds: string[]): AgentPermissionMutation[] {
    return [...new Set(mcpIds)].map((mcpId) => ({ kind: ToolCallPermissionKind.MCP, mcpId: mcpId as never }));
  }

  private sortToolSummaries(tools: AssignableToolSummary[]): AssignableToolSummary[] {
    return [...tools].sort((left, right) => {
      const leftGroup = left.group ?? '';
      const rightGroup = right.group ?? '';
      return leftGroup.localeCompare(rightGroup) || left.name.localeCompare(right.name);
    });
  }

  private scoreToolSummaryMatch(tool: AssignableToolSummary, normalizedQuery: string): number {
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    const name = tool.name.toLowerCase();
    const group = (tool.group ?? '').toLowerCase();
    const description = tool.description.toLowerCase();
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
