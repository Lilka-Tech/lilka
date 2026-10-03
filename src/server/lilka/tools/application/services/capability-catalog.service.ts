import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { resolveAcpToolStrategy } from '@/server/lilka/messages/outbound/adapters/resolve-acp-tool-strategy';
import type { AgencyCompletionMode } from '@/server/lilka/tasks/domain/types/task.types';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { agencyRuntimeCatalogCopy, listAgencyRuntimeCapabilities } from '@/server/lilka/tools/domain/descriptors/agency-runtime-capabilities';
import { ToolRepository } from '@/server/lilka/tools/domain/repositories/tool.repository';
import { advisorToolName, advisorToolNamesFor } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import { isToolPermissionSelectable } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import type { CapabilityCatalogItem, CapabilityCatalogOrigin } from '@/server/lilka/tools/domain/types/capability-catalog.types';
import type { ToolDefinition, ToolParametersSchema } from '@/server/lilka/tools/domain/types/tool.types';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { serverMessage } from '@/server/shared/i18n/server-messages';
import { isSubagentToolAvailable, type SubagentRole } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';

const SKILL_ACCESS_NAMES = new Set(['search_skills', 'read_skill', 'execute_skill_script']);
const DISCOVERY_PROXY_NAMES = new Set(['search_tools', 'execute_tool', 'find_mcp', 'execute_mcp']);
const BACKGROUND_NAMES = new Set(['check_process', 'await_process']);
const SUBAGENT_NAMES = new Set(['spawn_subagent', 'spawn_subagent_team', 'submit_result']);
const SENSITIVE_KEY = /(token|secret|authorization|cookie|password|api[-_]?key|env|header)/i;

@Injectable()
export class CapabilityCatalogService {
  constructor(
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
    private readonly tools: ToolRepository,
    private readonly registry: ToolRegistryContract,
    @Optional() private readonly customToolRuntime?: CustomToolRuntimeService,
  ) {}

  async query(input: {
    agentId: string;
    projectId?: string;
    currentDepth?: number;
    maxDepth?: number;
    subagentRole?: SubagentRole;
    agencyExecutionPreview?: AgencyCompletionMode;
  }): Promise<CapabilityCatalogItem[]> {
    const agent = await this.agents.findOne({
      where: { id: input.agentId as UUID },
      relations: [
        'model',
        'toolCallPermissions',
        'toolCallPermissions.tool',
        'toolCallPermissions.tool.group',
        'toolCallPermissions.mcp',
        'toolCallPermissions.skill',
      ],
    });
    if (!agent) throw new NotFoundException(`Agent with id ${input.agentId} not found`);
    if (input.projectId && agent.scopeProjectId && agent.scopeProjectId !== input.projectId) {
      throw new BadRequestException('Agent does not belong to the requested project');
    }

    const persisted = await this.tools.findAll();
    const persistedByName = new Map(persisted.filter((tool) => tool.kind !== 'custom').map((tool) => [tool.name, tool]));
    const selectedToolIds = new Set<string>(
      (agent.toolCallPermissions ?? []).flatMap((permission) =>
        permission.kind === ToolCallPermissionKind.TOOL && permission.toolId ? [permission.toolId] : [],
      ),
    );
    const selectedSkills = (agent.toolCallPermissions ?? []).filter((permission) => permission.kind === ToolCallPermissionKind.SKILL && permission.skill);
    const selectedMcps = (agent.toolCallPermissions ?? []).filter((permission) => permission.kind === ToolCallPermissionKind.MCP && permission.mcp);
    const isAcp = agent.executionSequence?.length ? agent.executionSequence.some((entry) => entry.type === 'acp') : agent.type === AgentType.ACP;
    const isSystemOne = !isAcp && agent.model?.interactionKind === 'choice';
    const toolMode = agent.toolUseMode ?? AgentCapabilityMode.DIRECT;
    const activeProjectId = input.projectId ?? agent.scopeProjectId ?? undefined;

    const result = this.registry.values().map((definition) => {
      const entity = persistedByName.get(definition.name);
      const instruction = definition.dbSource === 'instruction';
      const discovery = DISCOVERY_PROXY_NAMES.has(definition.name);
      const skill = SKILL_ACCESS_NAMES.has(definition.name);
      const background = BACKGROUND_NAMES.has(definition.name);
      const subagent = SUBAGENT_NAMES.has(definition.name);
      const selectable = isToolPermissionSelectable(Boolean(entity), definition);
      const selected = Boolean(entity && selectedToolIds.has(entity.id));
      const discoveryEffective =
        discovery && this.discoveryProxyEffective(definition.name, selectedToolIds.size, selectedSkills.length, selectedMcps.length, agent);
      const effective = background
        ? agent.toolExecutionMode === ToolExecutionMode.ASYNC
        : skill
          ? selectedSkills.length > 0 && agent.skillUseMode === AgentCapabilityMode.DIRECT && definition.name !== 'search_skills'
          : discovery
            ? discoveryEffective
            : subagent
              ? selected &&
                toolMode === AgentCapabilityMode.DIRECT &&
                isSubagentToolAvailable(definition.name, input.currentDepth === undefined ? undefined : input)
              : instruction
                ? false
                : selected && toolMode === AgentCapabilityMode.DIRECT;
      const origin: CapabilityCatalogOrigin = skill
        ? 'skill-runtime'
        : discovery || instruction
          ? 'discovery-runtime'
          : background
            ? 'execution-runtime'
            : subagent
              ? 'subagent-runtime'
              : isAcp
                ? 'acp'
                : 'registry';

      return this.item(definition, {
        key: `${origin}:${definition.name}`,
        origin,
        selectable,
        selected,
        automatic: !selectable,
        availability: effective ? 'available' : discovery || skill || background || subagent ? 'conditional' : selected ? 'conditional' : 'available',
        effective,
        reasonCode: this.reasonCode({ selected, selectable, effective, instruction, discovery, skill, background, isAcp }),
        reason: this.reason({ selected, selectable, effective, instruction, discovery, skill, background, isAcp }),
        permission: selectable && entity ? { kind: 'tool', id: entity.id } : undefined,
        protocolEffect: isAcp ? this.protocolEffect(definition, agent) : 'native-tool',
      });
    });

    for (const definition of listAgencyRuntimeCapabilities(input.agencyExecutionPreview ? { previewMode: input.agencyExecutionPreview } : undefined)) {
      const copy = agencyRuntimeCatalogCopy(definition);
      result.push(
        this.item(definition, {
          key: `agency-runtime:${definition.name}`,
          origin: 'agency-runtime',
          selectable: false,
          selected: false,
          automatic: true,
          availability: 'conditional',
          effective: false,
          reasonCode: copy.reasonCode,
          reason: copy.reason,
          effectiveWhen: copy.effectiveWhen,
          protocolEffect: 'native-tool',
          scopes: [definition.catalogScope, 'system'],
        }),
      );
    }

    for (const tool of persisted.filter((candidate) => candidate.kind === 'custom' && candidate.projectId === activeProjectId)) {
      const readiness = await this.customToolRuntime?.readiness(tool, activeProjectId);
      const selectable = readiness?.available ?? (Boolean(tool.executor && tool.runtimeName && tool.projectId) && tool.status === 'ready');
      const selected = selectedToolIds.has(tool.id);
      const customTransport = isAcp ? (resolveAcpToolStrategy(agent) === 'native' ? 'ignored' : 'mcp') : 'native-tool';
      const effective = selectable && selected && (isAcp ? customTransport !== 'ignored' : toolMode === AgentCapabilityMode.DIRECT);
      const displayName = tool.displayName?.trim() || tool.name;
      result.push({
        key: `project-tool:${tool.id}`,
        kind: 'tool',
        name: displayName,
        ref: tool.ref ?? undefined,
        runtimeName: tool.runtimeName ?? undefined,
        packRef: tool.packRef ?? undefined,
        description: tool.description.slice(0, 2000),
        parametersSchema: this.sanitizeSchema(tool.parametersSchema),
        group: {
          key: tool.group?.id ?? 'project-tools',
          name: tool.group?.name ?? 'Ferramentas do projeto',
        },
        origin: 'project-tool',
        owner: { type: 'project', id: tool.projectId ?? undefined, name: 'Projeto atual' },
        scopes: ['agent', 'project-workspace'],
        selectable,
        selected,
        automatic: false,
        availability: selectable ? (effective ? 'available' : 'conditional') : 'unavailable',
        effective,
        reasonCode: selectable
          ? selected
            ? effective
              ? 'EFFECTIVE_IN_AGENT_CONTEXT'
              : 'SELECTED_MODE_INACTIVE'
            : 'NOT_SELECTED'
          : (readiness?.reasonCode ?? 'PROJECT_TOOL_NOT_READY'),
        reason: selectable
          ? `${selected ? 'Linked' : 'Available'} in this project · v${tool.version ?? 'unversioned'} · ${tool.status}.`
          : (readiness?.reason ?? `Cannot be linked: status ${tool.status}; review the executor, runtime and revision approval.`),
        permission: { kind: 'tool', id: tool.id },
        protocolEffect: customTransport,
        revision: { version: tool.version, digest: tool.digest, status: readiness?.status ?? tool.status },
      });
    }

    for (const permission of selectedMcps) {
      const mcp = permission.mcp;
      if (!mcp) continue;
      for (const dynamicTool of mcp.tools ?? []) {
        result.push({
          ...this.item(dynamicTool, {
            key: `mcp:${mcp.id}:${dynamicTool.name}`,
            origin: 'mcp',
            selectable: false,
            selected: true,
            automatic: true,
            availability: 'dynamic',
            effective: false,
            reasonCode: 'MCP_METADATA_CACHED_NOT_PROBED',
            reason: serverMessage('errors.tools.persistedMetadataForAttachedMcpConnectionAnd', [mcp.name]),
            permission: { kind: 'mcp', id: mcp.id },
            dynamicState: 'cached',
            protocolEffect: isAcp ? 'mcp' : 'native-tool',
          }),
          owner: { type: 'mcp', id: mcp.id, name: mcp.name },
          scopes: ['agent', 'mcp'],
        });
      }
    }

    await this.appendAdvisorItems(result, agent, activeProjectId, toolMode);

    if (isSystemOne) {
      for (const item of result) item.actionSurface = capabilityActionProfile(item);
    }
    return result.sort((a, b) => a.group.name.localeCompare(b.group.name) || a.name.localeCompare(b.name));
  }

  /**
   * Appends one synthetic `ask_advisor_<slug>` catalog item per eligible advisor agent. Eligible
   * advisors are agents in the SAME project as the caller (globals are not eligible) excluding the
   * caller itself. Selecting an item creates a `kind: 'advisor'` permission targeting that agent.
   * Every project agent is selectable agent-to-agent (a2a), including ACP agents, which are
   * consulted through their configured ACP runtime. Effective only in DIRECT tool mode.
   */
  private async appendAdvisorItems(
    result: CapabilityCatalogItem[],
    agent: AgentEntity,
    activeProjectId: string | undefined,
    toolMode: AgentCapabilityMode,
  ): Promise<void> {
    if (!activeProjectId) return;
    const candidates = (await this.agents.find({ where: { scopeProjectId: activeProjectId as UUID }, relations: ['model'] })).filter(
      (candidate) => candidate.id !== agent.id,
    );
    if (candidates.length === 0) return;

    const grantedAdvisorIds = new Set(
      (agent.toolCallPermissions ?? []).flatMap((permission) =>
        permission.kind === ToolCallPermissionKind.ADVISOR && permission.advisorAgentId ? [permission.advisorAgentId] : [],
      ),
    );
    const toolNames = advisorToolNamesFor(candidates.map((candidate) => ({ id: candidate.id, name: candidate.name })));

    for (const advisor of candidates) {
      const toolName = toolNames.get(advisor.id) ?? advisorToolName({ id: advisor.id, name: advisor.name });
      const selected = grantedAdvisorIds.has(advisor.id as UUID);
      const isAcpAdvisor = advisor.type === AgentType.ACP;
      // Any project agent can be consulted agent-to-agent. ACP advisors run through the ACP runtime
      // (using their configured command/engine), so they are just as selectable as LLM advisors.
      const effective = selected && toolMode === AgentCapabilityMode.DIRECT;
      result.push({
        key: `advisor:${advisor.id}`,
        kind: 'tool',
        name: toolName,
        description: isAcpAdvisor
          ? `Consult the "${advisor.name}" agent (ACP) as a one-shot advisor. Provide a self-contained question and optional context; the advisor answers in a single turn through its configured ACP runtime.`
          : `Consult the "${advisor.name}" agent as a one-shot advisor. Provide a self-contained question and optional context; the advisor answers in a single turn using its own prompt, model, and tools.`,
        group: { key: 'a2a', name: 'a2a - agent to agent' },
        origin: 'advisor',
        owner: { type: 'advisor', id: advisor.id, name: advisor.name },
        scopes: ['agent'],
        selectable: true,
        selected,
        automatic: false,
        availability: effective ? 'available' : 'conditional',
        effective,
        reasonCode: effective ? 'EFFECTIVE_IN_AGENT_CONTEXT' : selected ? 'SELECTED_MODE_INACTIVE' : 'NOT_SELECTED',
        reason: effective
          ? 'Included in the effective set: the agent can consult this advisor.'
          : selected
            ? 'Selected, but only effective in direct tool mode (DIRECT).'
            : 'Available in the catalog, but not selected for this agent.',
        permission: { kind: 'advisor', id: advisor.id },
        protocolEffect: 'native-tool',
      });
    }
  }

  private item(
    definition: Pick<ToolDefinition, 'name' | 'description' | 'group' | 'parametersSchema'>,
    state: Omit<CapabilityCatalogItem, 'kind' | 'name' | 'description' | 'parametersSchema' | 'group' | 'owner' | 'scopes'> & {
      scopes?: CapabilityCatalogItem['scopes'];
    },
  ): CapabilityCatalogItem {
    return {
      kind: DISCOVERY_PROXY_NAMES.has(definition.name) ? 'discovery-proxy' : definition.name.startsWith('progressive_') ? 'instruction' : 'tool',
      name: definition.name,
      description: definition.description.slice(0, 2000),
      parametersSchema: this.sanitizeSchema(definition.parametersSchema),
      group: { key: definition.group, name: definition.group },
      owner: { type: state.origin === 'registry' ? definition.group : state.origin },
      scopes: state.scopes ?? ['agent'],
      ...state,
    };
  }

  private discoveryProxyEffective(name: string, toolCount: number, skillCount: number, mcpCount: number, agent: AgentEntity): boolean {
    if (name === 'find_mcp' || name === 'execute_mcp') return mcpCount > 0 && agent.mcpUseMode === AgentCapabilityMode.DISCOVERY;
    return (toolCount > 0 && agent.toolUseMode === AgentCapabilityMode.DISCOVERY) || (skillCount > 0 && agent.skillUseMode === AgentCapabilityMode.DISCOVERY);
  }

  private protocolEffect(definition: Pick<ToolDefinition, 'name'>, agent: AgentEntity): 'fs' | 'terminal' | 'mcp' | 'ignored' {
    const strategy = resolveAcpToolStrategy(agent);
    if (strategy === 'mcp') return 'mcp';
    if (definition.name === 'file_read' || definition.name === 'file_write') return 'fs';
    if (definition.name === 'run_shell') return 'terminal';
    return strategy === 'native' ? 'ignored' : 'mcp';
  }

  private reasonCode(input: {
    selected: boolean;
    selectable: boolean;
    effective: boolean;
    instruction: boolean;
    discovery: boolean;
    skill: boolean;
    background: boolean;
    isAcp: boolean;
  }): string {
    if (input.effective) return input.isAcp ? 'ACP_CAPABILITY_EFFECTIVE' : 'EFFECTIVE_IN_AGENT_CONTEXT';
    if (input.instruction) return 'RUNTIME_INSTRUCTION';
    if (input.discovery) return 'DISCOVERY_MODE_REQUIRED';
    if (input.skill) return 'SKILL_ATTACHMENT_REQUIRED';
    if (input.background) return 'ASYNC_MODE_REQUIRED';
    if (input.selectable && !input.selected) return 'NOT_SELECTED';
    return 'NOT_EFFECTIVE_IN_CONTEXT';
  }

  private reason(input: {
    selected: boolean;
    selectable: boolean;
    effective: boolean;
    instruction: boolean;
    discovery: boolean;
    skill: boolean;
    background: boolean;
    isAcp: boolean;
  }): string {
    if (input.effective)
      return input.isAcp
        ? 'The selected permission is exposed through the configured ACP strategy (native protocol or MCP bridge).'
        : 'Included in the effective set for the current agent configuration.';
    if (input.instruction) return 'Internal instruction sent by the runtime when the matching progressive mode is active.';
    if (input.discovery) return 'Automatic proxy; only effective when authorized capabilities exist in progressive mode.';
    if (input.skill) return 'Tool derived from an attached skill; it has no individual permission.';
    if (input.background) return 'Automatic helper available only in asynchronous execution mode.';
    if (input.selectable && !input.selected) return 'Available in the catalog, but not selected for this agent.';
    return 'Visible for transparency, but not effective in this context.';
  }

  private sanitizeSchema(schema: ToolParametersSchema): ToolParametersSchema | undefined {
    const clean = (value: unknown, depth: number): unknown => {
      if (depth > 6) return '[truncated]';
      if (Array.isArray(value)) return value.slice(0, 100).map((entry) => clean(entry, depth + 1));
      if (!value || typeof value !== 'object') return typeof value === 'string' ? value.slice(0, 1000) : value;
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .filter(([key]) => !SENSITIVE_KEY.test(key))
          .slice(0, 100)
          .map(([key, entry]) => [key, clean(entry, depth + 1)]),
      );
    };
    const result = clean(schema, 0);
    return result && typeof result === 'object' && !Array.isArray(result) ? (result as ToolParametersSchema) : undefined;
  }
}

/** Catalog classification describes materialization requirements; the live surface remains authoritative. */
export function capabilityActionProfile(
  item: Pick<CapabilityCatalogItem, 'name' | 'runtimeName' | 'origin' | 'parametersSchema' | 'protocolEffect'>,
): NonNullable<CapabilityCatalogItem['actionSurface']> {
  const name = item.runtimeName ?? item.name;
  const provider =
    item.origin === 'mcp'
      ? 'mcp'
      : item.origin === 'skill-runtime' || /skill/.test(name)
        ? 'skills'
        : item.protocolEffect === 'fs' || /^(file_|dir_|shell_cat$|shell_ls$)/.test(name)
          ? 'filesystem'
          : 'tools';
  if (provider === 'filesystem' && /^(file_read|shell_cat|dir_list|shell_ls)$/.test(name))
    return { provider, mode: 'choice', generatedFields: [], discovery: 'required', systemOne: 'available_after_discovery' };
  if (provider === 'filesystem' && name === 'file_write')
    return { provider, mode: 'choice+generate', generatedFields: ['content'], discovery: 'required', systemOne: 'unavailable' };
  if (['search_tools', 'find_mcp', 'search_skills', 'read_skill'].includes(name))
    return { provider, mode: 'choice', generatedFields: [], discovery: 'required', systemOne: 'available_after_discovery' };
  const properties = item.parametersSchema?.properties;
  const generatedFields =
    properties && typeof properties === 'object'
      ? Object.entries(properties).flatMap(([key, field]) => {
          if (!field || typeof field !== 'object') return [key];
          if ('const' in field || 'default' in field || ('enum' in field && Array.isArray(field.enum)) || ('type' in field && field.type === 'boolean'))
            return [];
          return [key];
        })
      : [];
  return {
    provider,
    mode: generatedFields.length ? 'contextual' : 'choice',
    generatedFields,
    discovery: 'required',
    systemOne: generatedFields.length ? 'context_dependent' : 'available_after_discovery',
  };
}
