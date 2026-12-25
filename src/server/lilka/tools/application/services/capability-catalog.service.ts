import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { readNativeDelegationTarget } from '@/server/lilka/agents/domain/services/native-delegation-target';
import { resolveAcpToolStrategy } from '@/server/lilka/messages/outbound/adapters/resolve-acp-tool-strategy';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { AgencyCompletionMode } from '@/server/lilka/tasks/domain/types/task.types';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { agencyRuntimeCatalogCopy, listAgencyRuntimeCapabilities } from '@/server/lilka/tools/domain/descriptors/agency-runtime-capabilities';
import { ToolRepository } from '@/server/lilka/tools/domain/repositories/tool.repository';
import { advisorToolName, advisorToolNamesFor, advisorToolNameWithId } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import { isToolPermissionSelectable } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import type { CapabilityCatalogItem, CapabilityCatalogOrigin } from '@/server/lilka/tools/domain/types/capability-catalog.types';
import type { ToolDefinition, ToolParametersSchema } from '@/server/lilka/tools/domain/types/tool.types';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { serverMessage } from '@/server/shared/i18n/server-messages';
import { acpNativeDelegationSchemas, hasPersistedNativeDelegationEngine } from '@/server/shared/types/acp-native-delegation';
import { isStreamInterceptedToolName, isSubagentToolAvailable, type SubagentRole } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { CAPABILITY_MODEL_SLOTS, type CapabilityModelSlot } from '@/shared/models/capability-defaults.schema';
import { modelHasCapability } from '@/shared/models/model-capabilities';
import { TOOL_CAPABILITY_REQUIREMENTS } from '@/shared/models/model-pipeline-tasks';

const SKILL_ACCESS_NAMES = new Set(['search_skills', 'read_skill', 'execute_skill_script']);
const DISCOVERY_PROXY_NAMES = new Set(['list_tools', 'search_tools', 'execute_tools', 'execute_tool']);
const BACKGROUND_NAMES = new Set(['check_process', 'await_process']);
const SUBAGENT_NAMES = new Set(['spawn_subagent', 'spawn_subagent_team', 'submit_result', 'message_subagent']);
const SENSITIVE_KEY = /(token|secret|authorization|cookie|password|api[-_]?key|env|header)/i;

type CapabilityReadinessSnapshot = {
  slotModels: Map<CapabilityModelSlot, ModelEntity>;
  activeModel: ModelEntity | null;
};

function formatModelLabel(model: ModelEntity): string {
  return model.provider?.name ? `${model.provider.name} / ${model.name}` : model.name;
}

function resolveFallbackSequenceModelId(agent: AgentEntity): string | undefined {
  if (agent.model) return undefined;
  return agent.executionSequence?.find((entry) => entry.type === 'model')?.id;
}

function collectUniqueModelIds(slotModelIds: ReadonlyMap<CapabilityModelSlot, string>, extraId?: string): string[] {
  const ids = new Set<string>(slotModelIds.values());
  if (extraId) ids.add(extraId);
  return [...ids];
}

function populateSlotModels(
  target: Map<CapabilityModelSlot, ModelEntity>,
  slotModelIds: ReadonlyMap<CapabilityModelSlot, string>,
  byId: ReadonlyMap<string, ModelEntity>,
): void {
  for (const [slot, modelId] of slotModelIds) {
    const found = byId.get(modelId);
    if (found) target.set(slot, found);
  }
}

function collectSlotModelIds(settings: UserSettingsEntity | null): Map<CapabilityModelSlot, string> {
  const slotModelIds = new Map<CapabilityModelSlot, string>();
  if (!settings) return slotModelIds;
  for (const slot of CAPABILITY_MODEL_SLOTS) {
    const directId = settings.defaultCapabilityModels?.[slot]?.modelId;
    if (directId) slotModelIds.set(slot, directId);
  }
  if (!slotModelIds.has('transcription') && settings.transcriptionModelId) slotModelIds.set('transcription', settings.transcriptionModelId);
  if (!slotModelIds.has('embeddings') && settings.embeddingModelId) slotModelIds.set('embeddings', settings.embeddingModelId);
  return slotModelIds;
}

function resolveRequirementStatus(toolName: string, readiness: CapabilityReadinessSnapshot): CapabilityCatalogItem['modelRequirement'] {
  const req = TOOL_CAPABILITY_REQUIREMENTS[toolName];
  if (!req) return undefined;

  const slotModel = readiness.slotModels.get(req.slot);
  if (slotModel && modelHasCapability(slotModel, req.requiredCapability)) {
    return { slot: req.slot, pipelineTasks: [...req.pipelineTasks], status: 'ready', resolvedModelLabel: formatModelLabel(slotModel) };
  }
  if (req.supportsActiveModelFallback && readiness.activeModel && modelHasCapability(readiness.activeModel, req.requiredCapability)) {
    return {
      slot: req.slot,
      pipelineTasks: [...req.pipelineTasks],
      status: 'fallback_active_model',
      resolvedModelLabel: formatModelLabel(readiness.activeModel),
    };
  }
  return { slot: req.slot, pipelineTasks: [...req.pipelineTasks], status: 'unconfigured' };
}

@Injectable()
export class CapabilityCatalogService {
  constructor(
    @InjectRepository(AgentEntity) private readonly agents: Repository<AgentEntity>,
    private readonly tools: ToolRepository,
    private readonly registry: ToolRegistryContract,
    @Optional() private readonly customToolRuntime?: CustomToolRuntimeService,
    @Optional() private readonly dotAgentsToolFiles?: DotAgentsToolFilesService,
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
        'model.provider',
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
    const isAcp = agent.executionSequence?.length ? agent.executionSequence[0].type === 'acp' : agent.type === AgentType.ACP;
    const activeProjectId = input.projectId ?? agent.scopeProjectId ?? undefined;
    const capabilityModelReadiness = await this.loadCapabilityModelReadiness(agent);

    const result = this.registry.values().map((definition) => {
      const entity = persistedByName.get(definition.name);
      const instruction = definition.dbSource === 'instruction';
      const discovery = DISCOVERY_PROXY_NAMES.has(definition.name);
      const skill = SKILL_ACCESS_NAMES.has(definition.name);
      const background = BACKGROUND_NAMES.has(definition.name);
      const subagent = SUBAGENT_NAMES.has(definition.name);
      const selectable = isToolPermissionSelectable(Boolean(entity), definition);
      const selected = Boolean(entity && selectedToolIds.has(entity.id));
      const discoveryEffective = discovery && this.discoveryProxyEffective(definition.name, selectedToolIds.size, selectedSkills.length, selectedMcps.length);
      const effective = background
        ? agent.toolExecutionMode === ToolExecutionMode.ASYNC
        : skill
          ? selectedSkills.length > 0
          : discovery
            ? discoveryEffective
            : subagent
              ? selected && isSubagentToolAvailable(definition.name, input.currentDepth === undefined ? undefined : input)
              : instruction
                ? false
                : false;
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
        reasonCode: this.reasonCode({
          selected,
          selectable,
          effective,
          instruction,
          discovery,
          skill,
          background,
          isAcp,
        }),
        reason: this.reason({
          selected,
          selectable,
          effective,
          instruction,
          discovery,
          skill,
          background,
          isAcp,
        }),
        permission: selectable && entity ? { kind: 'tool', id: entity.id } : undefined,
        protocolEffect: isAcp ? this.protocolEffect(definition, agent) : 'native-tool',
        modelRequirement: resolveRequirementStatus(definition.name, capabilityModelReadiness),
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
      const effective = false;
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
        owner: {
          type: 'project',
          id: tool.projectId ?? undefined,
          name: 'Projeto atual',
        },
        scopes: ['agent', 'project-workspace'],
        selectable,
        selected,
        automatic: false,
        availability: selectable ? (effective ? 'available' : 'conditional') : 'unavailable',
        effective,
        reasonCode: selectable ? (selected ? 'PROXY_AUTHORIZED' : 'NOT_SELECTED') : (readiness?.reasonCode ?? 'PROJECT_TOOL_NOT_READY'),
        reason: selectable
          ? selected
            ? `Linked in this project · v${tool.version ?? 'unversioned'} · ${tool.status}; authorized through execute_tools.`
            : `Available in this project · v${tool.version ?? 'unversioned'} · ${tool.status}.`
          : (readiness?.reason ?? `Cannot be linked: status ${tool.status}; review the executor, runtime and revision approval.`),
        permission: { kind: 'tool', id: tool.id },
        protocolEffect: customTransport,
        revision: {
          version: tool.version,
          digest: tool.digest,
          status: readiness?.status ?? tool.status,
        },
      });
    }

    if (activeProjectId && this.dotAgentsToolFiles) {
      const existingNames = new Set(result.map((entry) => entry.runtimeName ?? entry.name));
      const projectCatalog = await this.dotAgentsToolFiles.listProjectTools(activeProjectId).catch(() => ({ tools: [], packs: [] }));
      for (const dotTool of projectCatalog.tools) {
        const toolName = typeof dotTool.definition.name === 'string' ? dotTool.definition.name : dotTool.slug;
        if (existingNames.has(toolName)) continue;
        existingNames.add(toolName);
        const customTransport = isAcp ? (resolveAcpToolStrategy(agent) === 'native' ? 'ignored' : 'mcp') : 'native-tool';
        result.push({
          key: `project-dotagents-tool:${dotTool.packSlug}:${dotTool.slug}`,
          kind: 'tool',
          name: toolName,
          runtimeName: toolName,
          packRef: dotTool.packSlug,
          description: typeof dotTool.definition.description === 'string' ? dotTool.definition.description.slice(0, 2000) : `Project tool ${toolName}`,
          parametersSchema:
            dotTool.definition.parameters && typeof dotTool.definition.parameters === 'object'
              ? this.sanitizeSchema(dotTool.definition.parameters as ToolParametersSchema)
              : undefined,
          group: {
            key: dotTool.packSlug,
            name: dotTool.packSlug,
          },
          origin: 'project-tool',
          owner: {
            type: 'project',
            id: activeProjectId,
            name: 'Projeto atual',
          },
          scopes: ['agent', 'project-workspace'],
          selectable: false,
          selected: true,
          automatic: true,
          availability: 'conditional',
          effective: false,
          reasonCode: 'PROJECT_DOTAGENTS_TOOL_AVAILABLE',
          reason: `Project .agents/tools/${dotTool.packSlug}/${dotTool.slug}.ts available through execute_tools.`,
          protocolEffect: customTransport,
        });
      }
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

    await this.appendAdvisorItems(result, agent, activeProjectId);

    const acpOwnedProject =
      !isAcp || !this.agents.manager?.connection
        ? true
        : Boolean(activeProjectId && (await this.agents.manager.connection.getRepository(ProjectEntity).findOneBy({ id: activeProjectId as never }))?.ownerId);
    if (isAcp)
      result.push(
        this.item(
          {
            name: 'inspect_delegation',
            group: 'ai',
            description:
              'Read only the current caller/run delegation receipt metadata. Unknown outcomes require explicit human closure; inspection never retries or changes execution.',
            parametersSchema: {
              type: 'object',
              properties: { invocationId: { type: 'string', format: 'uuid' } },
              required: ['invocationId'],
              additionalProperties: false,
            },
          },
          {
            key: 'acp:inspect_delegation',
            origin: 'acp',
            selectable: false,
            selected: true,
            automatic: true,
            availability: acpOwnedProject ? 'available' : 'unavailable',
            effective: acpOwnedProject,
            reasonCode: 'ACP_DELEGATION_INSPECTION',
            reason: 'Read-only inspection within the account-owned project and captured caller/run scope.',
            protocolEffect: 'mcp',
          },
        ),
      );
    if (isAcp)
      for (const item of result) {
        if (!acpOwnedProject && (item.origin === 'advisor' || ['spawn_subagent', 'spawn_subagent_team'].includes(item.runtimeName ?? item.name))) {
          item.selectable = false;
          item.effective = false;
          item.automatic = false;
          item.availability = 'unavailable';
          item.reasonCode = 'ACP_NATIVE_DELEGATION_OWNERSHIP_REQUIRED';
          item.reason =
            'Persisted native delegation requires an account-owned project. Clone a legacy local project into your account before granting execution.';
          continue;
        }
        if (item.origin === 'advisor') continue;
        if (!isStreamInterceptedToolName(item.runtimeName ?? item.name)) continue;
        const targets = result
          .filter((candidate) => candidate.origin === 'advisor' && candidate.selected && candidate.selectable)
          .map((candidate) => candidate.permission!.id);
        if (['spawn_subagent', 'spawn_subagent_team'].includes(item.runtimeName ?? item.name) && targets.length) {
          item.selectable = false;
          item.automatic = true;
          item.effective = true;
          item.availability = 'available';
          item.reasonCode = 'ACP_PERSISTED_NATIVE_DELEGATION';
          item.reason = 'Runs explicitly granted native agents with their own engines; requires a stable invocationId and persisted targetAgentId.';
          item.description =
            item.name === 'spawn_subagent_team'
              ? 'Run up to three authorized persisted native agents in parallel. Each member uses its own configuration; cancellation joins every member.'
              : 'Run one authorized persisted native agent using its own configuration. ACP never supplies a replacement parent model.';
          const schemas = acpNativeDelegationSchemas(targets);
          item.parametersSchema = (item.name === 'spawn_subagent_team' ? schemas.team : schemas.spawn) as ToolParametersSchema;
          item.protocolEffect = 'mcp';
          continue;
        }
        // Preserve configured grants visibly; never promise a native interceptor in an ACP-owned loop.
        item.selectable = false;
        item.automatic = false;
        item.effective = false;
        item.availability = 'unavailable';
        item.reasonCode = 'ACP_NATIVE_DELEGATION_UNSUPPORTED';
        item.reason =
          'This ACP executor cannot run native Lilka delegation tools. Select a native model executor to enable them. Existing grants are preserved and may be explicitly removed. ACP-owned tools follow the provider policy.';
        item.effectiveWhen = 'A native model executor with delegation context is active.';
      }
    return result.sort((a, b) => a.group.name.localeCompare(b.group.name) || a.name.localeCompare(b.name));
  }

  /**
   * Appends one synthetic `ask_advisor_<slug>` catalog item per eligible advisor agent. Eligible
   * advisors are agents in the SAME project as the caller (globals are not eligible) excluding the
   * caller itself. Selecting an item creates a `kind: 'advisor'` permission targeting that agent.
   * Every project agent is selectable agent-to-agent (a2a), including ACP agents, which are
   * consulted through their configured ACP runtime. Effective when selected for this agent.
   */
  private async appendAdvisorItems(result: CapabilityCatalogItem[], agent: AgentEntity, activeProjectId: string | undefined): Promise<void> {
    if (!activeProjectId) return;
    const candidates = (
      await this.agents.find({
        where: { scopeProjectId: activeProjectId as UUID },
        relations: ['model'],
      })
    ).filter((candidate) => candidate.id !== agent.id);
    if (candidates.length === 0) return;

    const grantedAdvisorIds = new Set(
      (agent.toolCallPermissions ?? []).flatMap((permission) =>
        permission.kind === ToolCallPermissionKind.ADVISOR && permission.advisorAgentId ? [permission.advisorAgentId] : [],
      ),
    );
    const toolNames = advisorToolNamesFor(
      candidates.map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
      })),
    );

    for (const advisor of candidates) {
      const callerIsAcp = agent.executionSequence?.length ? agent.executionSequence[0].type === 'acp' : agent.type === AgentType.ACP;
      const toolName = callerIsAcp ? advisorToolNameWithId(advisor) : (toolNames.get(advisor.id) ?? advisorToolName({ id: advisor.id, name: advisor.name }));
      const selected = grantedAdvisorIds.has(advisor.id as UUID);
      const isAcpAdvisor = advisor.type === AgentType.ACP;
      const nativeTarget = this.agents.manager?.connection
        ? Boolean(await readNativeDelegationTarget(this.agents.manager.connection, advisor.id))
        : hasPersistedNativeDelegationEngine(advisor);
      // Any project agent can be consulted agent-to-agent. ACP advisors run through the ACP runtime
      // (using their configured command/engine), so they are just as selectable as LLM advisors.
      const effective = selected && (!callerIsAcp || nativeTarget);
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
        selectable: !callerIsAcp || nativeTarget,
        selected,
        automatic: false,
        availability: effective ? 'available' : 'conditional',
        effective,
        reasonCode: effective ? 'EFFECTIVE_IN_AGENT_CONTEXT' : selected ? 'SELECTED_MODE_INACTIVE' : 'NOT_SELECTED',
        reason: effective ? 'Included in the effective set: the agent can consult this advisor.' : 'Available in the catalog, but not selected for this agent.',
        permission: { kind: 'advisor', id: advisor.id },
        protocolEffect: callerIsAcp ? 'mcp' : 'native-tool',
        ...(callerIsAcp
          ? {
              parametersSchema: acpNativeDelegationSchemas([advisor.id]).advisor as ToolParametersSchema,
              reasonCode: nativeTarget ? (selected ? 'ACP_PERSISTED_NATIVE_DELEGATION' : 'NOT_SELECTED') : 'ACP_NATIVE_TARGET_REQUIRED',
              reason: nativeTarget
                ? 'Persisted native target with its own engine; delegation uses this explicit grant and a stable invocationId.'
                : 'This ACP bridge supports native targets only. Select an agent whose active executor is a configured native model.',
            }
          : {}),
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
      owner: {
        type: state.origin === 'registry' ? definition.group : state.origin,
      },
      scopes: state.scopes ?? ['agent'],
      ...state,
    };
  }

  private discoveryProxyEffective(name: string, toolCount: number, skillCount: number, mcpCount: number): boolean {
    return DISCOVERY_PROXY_NAMES.has(name) ? toolCount > 0 || skillCount > 0 || mcpCount > 0 : false;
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
    if (input.selectable && input.selected) return 'PROXY_AUTHORIZED';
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
    if (input.discovery) return 'Automatic proxy; effective when authorized capabilities exist (invoked through execute_tools).';
    if (input.skill) return 'Skill access tool; effective when a skill is attached to the agent.';
    if (input.background) return 'Automatic helper available only in asynchronous execution mode.';
    if (input.selectable && !input.selected) return 'Available in the catalog, but not selected for this agent.';
    if (input.selectable && input.selected) return 'Selected permission; runtime access is authorized through the execute_tools proxy.';
    return 'Visible for transparency, but not effective in this context.';
  }

  private async loadCapabilityModelReadiness(agent: AgentEntity): Promise<CapabilityReadinessSnapshot> {
    const slotModels = new Map<CapabilityModelSlot, ModelEntity>();
    const connection = this.agents.manager?.connection;
    const activeModel: ModelEntity | null = agent.model ?? null;
    if (!connection) return { slotModels, activeModel };

    const settings = await connection
      .getRepository(UserSettingsEntity)
      .findOne({ where: {} })
      .catch(() => null);
    const slotModelIds = collectSlotModelIds(settings);
    const activeSeqModelId = resolveFallbackSequenceModelId(agent);
    const idsToLoad = collectUniqueModelIds(slotModelIds, activeSeqModelId);
    if (idsToLoad.length === 0) return { slotModels, activeModel };

    const byId = await this.loadModelsMap(connection, idsToLoad);
    populateSlotModels(slotModels, slotModelIds, byId);
    return { slotModels, activeModel: activeModel ?? (activeSeqModelId ? (byId.get(activeSeqModelId) ?? null) : null) };
  }

  private async loadModelsMap(connection: NonNullable<Repository<AgentEntity>['manager']>['connection'], ids: string[]): Promise<Map<string, ModelEntity>> {
    const models: ModelEntity[] = await connection
      .getRepository(ModelEntity)
      .find({ where: { id: In(ids as UUID[]) }, relations: { provider: true } })
      .catch(() => [] as ModelEntity[]);
    return new Map<string, ModelEntity>(models.map((m) => [m.id as string, m] as const));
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
