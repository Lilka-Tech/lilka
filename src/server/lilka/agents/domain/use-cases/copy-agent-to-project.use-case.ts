import { ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { HarnessRefResolverService } from '@/server/lilka/projects/domain/services/harness-ref-resolver.service';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { CloneSkillToProjectUseCase } from '@/server/lilka/skills/domain/use-cases/clone-skill-to-project.use-case';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { resolveUniqueResourceName } from '@/server/shared/domain/resource-name-uniqueness';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { buildHarnessRef } from '@/server/shared/helpers/harness-ref.helper';
import { redactProjectSnapshotText, redactProjectSnapshotValue } from '@/server/shared/helpers/project-snapshot-security.helper';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectLinkContract } from '../contracts/project-link.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';
import { progressiveCapabilityModes, resolveAgentToolUseMode } from '../services/agent-capability-mode.policy';
import { CreateAgentUseCase } from './create-agent.use-case';

@Injectable()
export class CopyAgentToProjectUseCase {
  private static readonly pendingCopies = new Map<string, Promise<AgentEntity>>();

  constructor(
    @InjectPinoLogger(CopyAgentToProjectUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly createAgent: CreateAgentUseCase,
    @Optional()
    @Inject(ProjectLinkContract)
    private readonly projectLink?: ProjectLinkContract,
    @Optional() private readonly copyRefs?: HarnessRefResolverService,
    @Optional() private readonly projectRepository?: ProjectRepository,
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly cloneSkillToProject?: CloneSkillToProjectUseCase,
  ) {}

  async execute(agentId: UUID, targetProjectId: UUID, options: { selectedProjectSkillIds?: UUID[] } = {}): Promise<AgentEntity> {
    const key = `${targetProjectId}:agent:${agentId}`;
    const pending = CopyAgentToProjectUseCase.pendingCopies.get(key);
    if (pending) return pending;
    const operation = this.copyOnce(agentId, targetProjectId, options).finally(() => CopyAgentToProjectUseCase.pendingCopies.delete(key));
    CopyAgentToProjectUseCase.pendingCopies.set(key, operation);
    return operation;
  }

  private async copyOnce(agentId: UUID, targetProjectId: UUID, options: { selectedProjectSkillIds?: UUID[] }): Promise<AgentEntity> {
    this.logger.info(`Copying agent ${agentId} to project ${targetProjectId}`);

    const source = await this.agentRepository.findAgentById(agentId);

    if (source.scopeProjectId === targetProjectId) {
      throw new ConflictException(`Agent ${agentId} already belongs to project ${targetProjectId}`);
    }
    if (source.type === AgentType.ACP_DIRECT || Boolean(source.managedAcpProviderId)) {
      throw new ConflictException(`Global ACP harness "${source.name}" is already available in every project and does not need to be copied.`);
    }
    if (source.type === AgentType.SYSTEM) {
      throw new ConflictException(`System agent "${source.name}" cannot be copied into a project.`);
    }

    const lineageRef = `copy-agent:${agentId}`;
    const existingCopyId = await this.copyRefs?.resolveLocalId(targetProjectId, lineageRef);
    if (existingCopyId) {
      try {
        const existing = await this.agentRepository.findAgentById(existingCopyId as UUID);
        if (existing.scopeProjectId === targetProjectId) return existing;
      } catch {
        // A stale lineage is repaired by the successful copy below.
      }
    }

    const resolvedBackends = new Set((source.resolvedExecutionSequence ?? []).map((entry) => `${entry.type}:${entry.id}`));
    if ((source.executionSequence ?? []).some((entry) => !resolvedBackends.has(`${entry.type}:${entry.id}`))) {
      throw new ConflictException('Configure os backends ausentes do agente de origem antes de copiá-lo. Nenhum backend será ignorado na cópia.');
    }

    let reservationToken: string | null = null;
    if (this.copyRefs) {
      const reservation = await this.copyRefs.reserveCopy(targetProjectId, 'agent', lineageRef);
      reservationToken = reservation.ownerToken;
      if (!reservationToken) {
        const resolvedId = reservation.localId ?? (await this.copyRefs.waitForCopy(targetProjectId, lineageRef));
        if (!resolvedId) throw new ConflictException(`Timed out waiting for concurrent agent copy ${agentId}`);
        return this.agentRepository.findAgentById(resolvedId as UUID);
      }
    }

    const portablePermissions: Array<{
      kind: ToolCallPermissionKind;
      toolId?: UUID | null;
      mcpId?: UUID | null;
      skillId?: UUID | null;
      advisorAgentId?: UUID | null;
      advisorPolicy?: AdvisorPolicy | null;
    }> = (source.toolCallPermissions ?? [])
      .filter((permission) => {
        if (permission.kind === 'tool') return Boolean(permission.tool) && !permission.tool?.projectId && permission.tool?.kind !== 'custom';
        if (permission.kind === 'mcp') return Boolean(permission.mcp) && !permission.mcp?.originProjectId;
        if (permission.kind === 'skill') return Boolean(permission.skill) && !permission.skill?.originProjectId;
        return false;
      })
      .map((permission) => ({
        kind: permission.kind,
        toolId: permission.toolId,
        mcpId: permission.mcpId,
        skillId: permission.skillId,
        advisorAgentId: permission.advisorAgentId,
      }));
    const remappedPermissions: Array<{ kind: string; sourceId: UUID; targetId: UUID }> = [];
    const skillDependencies: NonNullable<AgentEntity['copyReport']>['skillDependencies'] = { cloned: [], reused: [], omitted: [] };
    const selectedProjectSkillIds = options.selectedProjectSkillIds ? new Set(options.selectedProjectSkillIds) : null;
    let copy: AgentEntity;
    const resetFields = ['acpEnv', 'knowledgeLabIds'];
    // Advisor permissions reference an advisor agent by ID. Those IDs do not exist in the
    // destination project, so remap each source advisor to a target agent with the same name.
    // When the target has multiple agents sharing that name, the mapping is ambiguous and that
    // advisor permission is dropped. Record a reset when any reference is lost.
    const targetAgentsForAdvisors = await this.agentRepository.findByProjectId(targetProjectId);
    const targetByNormalizedName = new Map<string, UUID[]>();
    for (const candidate of targetAgentsForAdvisors) {
      const key = candidate.name.trim().toLowerCase();
      const bucket = targetByNormalizedName.get(key) ?? [];
      bucket.push(candidate.id as UUID);
      targetByNormalizedName.set(key, bucket);
    }
    const sourceAdvisorPermissions = (source.toolCallPermissions ?? []).filter((permission) => permission.kind === 'advisor' && permission.advisorAgentId);
    if (sourceAdvisorPermissions.length > 0) {
      const mapped = new Set<UUID>();
      for (const permission of sourceAdvisorPermissions) {
        let name: string | undefined;
        try {
          const advisor = await this.agentRepository.findAgentById(permission.advisorAgentId as UUID);
          name = advisor?.name?.trim().toLowerCase();
        } catch {
          // A missing source advisor is simply not portable.
        }
        if (!name) continue;
        const candidates = targetByNormalizedName.get(name) ?? [];
        // Only an unambiguous single match is portable; duplicates cannot be resolved by name.
        if (candidates.length === 1) {
          mapped.add(candidates[0]);
          remappedPermissions.push({ kind: 'advisor', sourceId: permission.advisorAgentId as UUID, targetId: candidates[0] });
        }
      }
      for (const advisorAgentId of mapped) {
        const remapped = remappedPermissions.find((entry) => entry.kind === 'advisor' && entry.targetId === advisorAgentId);
        const original = sourceAdvisorPermissions.find((permission) => permission.advisorAgentId === remapped?.sourceId);
        portablePermissions.push({
          kind: ToolCallPermissionKind.ADVISOR,
          advisorAgentId,
          ...(original?.advisorPolicy ? { advisorPolicy: structuredClone(original.advisorPolicy) } : {}),
        });
      }
      if (mapped.size !== sourceAdvisorPermissions.length) resetFields.push('advisorPermissions');
    }
    const portableText = (field: 'name' | 'description' | 'systemPrompt') => {
      const value = source[field];
      if (typeof value !== 'string') return value;
      const sanitized = redactProjectSnapshotText(value);
      if (sanitized !== value) resetFields.push(field);
      return sanitized;
    };
    const portableLaunchField = (field: 'acpCommand' | 'acpArgs') => {
      const value = source[field];
      if (
        value &&
        (redactProjectSnapshotText(value) !== value ||
          /--(?:api[-_]?key|access[-_]?token|refresh[-_]?token|authorization|password|secret|token|credential)(?:\s|=)/i.test(value))
      ) {
        resetFields.push(field);
        return null;
      }
      return value;
    };
    const acpOptions = omitRedactedOptions(redactProjectSnapshotValue(source.acpOptions)) as AgentEntity['acpOptions'];
    if (JSON.stringify(acpOptions) !== JSON.stringify(source.acpOptions)) resetFields.push('acpOptions');
    try {
      for (const permission of source.toolCallPermissions ?? []) {
        if (permission.kind !== 'skill' || !permission.skillId || !permission.skill?.originProjectId) continue;
        if (selectedProjectSkillIds && !selectedProjectSkillIds.has(permission.skillId as UUID)) {
          skillDependencies.omitted.push({ sourceId: permission.skillId as UUID, name: permission.skill.name });
          continue;
        }
        if (!this.cloneSkillToProject) {
          skillDependencies.omitted.push({ sourceId: permission.skillId as UUID, name: permission.skill.name });
          continue;
        }
        const alreadyCloned = this.dataSource
          ? await this.dataSource.getRepository(SkillEntity).findOneBy({
              originProjectId: targetProjectId,
              clonedFromSkillId: permission.skillId as UUID,
            })
          : null;
        const cloned = await this.cloneSkillToProject.execute({
          sourceSkillId: permission.skillId,
          targetProjectId,
        });
        portablePermissions.push({ kind: ToolCallPermissionKind.SKILL, skillId: cloned.id as UUID });
        remappedPermissions.push({ kind: 'skill', sourceId: permission.skillId as UUID, targetId: cloned.id as UUID });
        const reportItem = { sourceId: permission.skillId as UUID, targetId: cloned.id as UUID, name: cloned.name };
        (alreadyCloned ? skillDependencies.reused : skillDependencies.cloned).push(reportItem);
      }
      // Only a durable mapping plus an existing destination-owned resource can
      // enable a project capability. Never fall back to parsing a source PK.
      if (this.copyRefs && this.dataSource) {
        for (const permission of source.toolCallPermissions ?? []) {
          const sourceId = permission.kind === 'tool' ? permission.toolId : permission.kind === 'mcp' ? permission.mcpId : permission.skillId;
          const owned =
            permission.kind === 'tool' ? Boolean(permission.tool?.projectId) : permission.kind === 'mcp' ? Boolean(permission.mcp?.originProjectId) : false;
          if (!owned || !sourceId) continue;
          // Advisor permissions are handled separately (portable-by-name); never build a harness ref for them.
          if (permission.kind === 'advisor') continue;
          const ref = permission.kind === 'tool' ? permission.tool?.ref : buildHarnessRef(permission.kind, sourceId);
          if (!ref) continue;
          const destinationId = await this.copyRefs.resolveMappedLocalId(targetProjectId, ref);
          if (!destinationId || destinationId === sourceId) continue;
          const destination =
            permission.kind === 'tool'
              ? await this.dataSource.getRepository(ToolEntity).findOneBy({ id: destinationId as UUID, projectId: targetProjectId })
              : permission.kind === 'mcp'
                ? await this.dataSource.getRepository(McpEntity).findOneBy({ id: destinationId as UUID, originProjectId: targetProjectId })
                : await this.dataSource.getRepository(SkillEntity).findOneBy({ id: destinationId as UUID, originProjectId: targetProjectId });
          if (!destination) continue;
          portablePermissions.push({
            kind: permission.kind,
            toolId: permission.kind === 'tool' ? (destinationId as UUID) : undefined,
            mcpId: permission.kind === 'mcp' ? (destinationId as UUID) : undefined,
            skillId: permission.kind === 'skill' ? (destinationId as UUID) : undefined,
          });
          remappedPermissions.push({ kind: permission.kind, sourceId, targetId: destinationId as UUID });
        }
      }
      const targetAgents = await this.agentRepository.findByProjectId(targetProjectId);
      const targetProject = await this.projectRepository?.findById(targetProjectId);
      const uniqueName = resolveUniqueResourceName(portableText('name') as string, targetAgents, { projectName: targetProject?.name });
      copy = await this.createAgent.execute({
        type: source.type,
        cognitiveKind: source.cognitiveKind ?? AgentCognitiveKind.SYSTEM_2,
        ...(source.explorationConfig ? { explorationConfig: structuredClone(source.explorationConfig) } : {}),
        name: uniqueName,
        description: portableText('description') as string,
        systemPrompt: portableText('systemPrompt'),
        defaultResponses: source.defaultResponses ?? [],
        acpCommand: portableLaunchField('acpCommand'),
        acpArgs: portableLaunchField('acpArgs'),
        // ACP environment values are credentials/configuration owned by the source.
        // The destination must configure them explicitly.
        acpEnv: null,
        acpOptions,
        ...progressiveCapabilityModes(),
        toolUseMode: resolveAgentToolUseMode(source.toolUseMode),
        toolExecutionMode: source.toolExecutionMode,
        injectSkillMarkdown: source.injectSkillMarkdown,
        generativeUiEnabled: source.generativeUiEnabled,
        injectKnowledgeContext: source.injectKnowledgeContext,
        injectProjectMemory: source.injectProjectMemory,
        injectUserMemory: source.injectUserMemory,
        // Portable definition only: logical requirements, no credentials or local bindings.
        ...(source.ioProfile ? { ioProfile: structuredClone(source.ioProfile) } : {}),
        ...(source.capabilityModels ? { capabilityModels: structuredClone(source.capabilityModels) } : {}),
        fallbackModelIds: source.fallbackModelIds,
        executionSequence: source.executionSequence,
        temperature: source.temperature,
        topP: source.topP,
        presencePenalty: source.presencePenalty,
        frequencyPenalty: source.frequencyPenalty,
        reasoningEffort: source.reasoningEffort,
        contextStrategy: source.contextStrategy,
        // Knowledge is project-owned. A copy never carries bindings across the project boundary.
        knowledgeLabIds: [],
        scopeType: AgentScopeType.PROJECT,
        scopeProjectId: targetProjectId,
        ...(source.model ? { model: { id: source.model.id } } : {}),
        ...(source.acpProvider ? { acpProvider: { id: source.acpProvider.id } } : {}),
        toolCallPermissions: portablePermissions,
      });
    } catch (error) {
      if (reservationToken) await this.copyRefs?.releaseCopy(targetProjectId, lineageRef, reservationToken);
      throw error;
    }

    this.logger.info(`Agent ${agentId} copied to project ${targetProjectId} as ${copy.id}`);

    try {
      const hookReport = await this.copyAgentHooks(source, copy, targetProjectId);
      await this.copyRefs?.registerMapping({
        projectId: targetProjectId,
        entityType: 'agent',
        harnessRef: lineageRef,
        localId: copy.id,
        remoteRef: agentId,
      });
      copy.copyReport = {
        copiedPermissionCount: portablePermissions.length,
        omittedProjectPermissionCount: (source.toolCallPermissions?.length ?? 0) - portablePermissions.length,
        resetFields,
        remappedPermissions,
        skillDependencies,
        hooks: hookReport,
        omittedRelations: ['agent-memory', 'triggers', 'agencies', 'commands', 'conversations', 'tasks', 'history'],
      };
      return copy;
    } catch (error) {
      // The repositories do not currently share an EntityManager. Compensate the
      // only externally observable partial state until that boundary is unified.
      await this.projectLink?.unlinkAgentFromAllProjects(copy.id as UUID).catch(() => undefined);
      await this.agentRepository.deleteAgent(copy.id);
      if (reservationToken) await this.copyRefs?.releaseCopy(targetProjectId, lineageRef, reservationToken);
      throw error;
    }
  }

  private async copyAgentHooks(source: AgentEntity, copy: AgentEntity, targetProjectId: UUID) {
    const report: NonNullable<NonNullable<AgentEntity['copyReport']>['hooks']> = {
      copied: 0,
      disabled: 0,
      omittedScopes: ['project', 'user'],
      remappedReferences: [],
    };
    if (!this.dataSource) return report;
    const hooks = new HookConfigurationRepository(this.dataSource);
    const sourceHooks = await hooks.listForOwner('agent', source.id);
    try {
      for (const definition of sourceHooks) {
        const actionIds = new Map(definition.actions.map((action) => [action.id, crypto.randomUUID()]));
        const actions = await Promise.all(
          definition.actions.map(async (action) => {
            const config = structuredClone(action.config) as unknown as Record<string, unknown>;
            config.id = actionIds.get(action.id)!;
            const referenceKey = ['agent', 'tool', 'server', 'source', 'script', 'transform'].find(
              (key) => config[key] && typeof config[key] === 'object' && typeof (config[key] as Record<string, unknown>).id === 'string',
            );
            let enabled = action.enabled;
            if (referenceKey) {
              const reference = config[referenceKey] as Record<string, unknown>;
              const sourceId = reference.id as string;
              let targetId: string | null = sourceId === source.id ? copy.id : null;
              const referenceType = reference.type === 'agent' || reference.type === 'tool' || reference.type === 'mcp' ? reference.type : null;
              if (!targetId && referenceType && this.copyRefs && source.scopeProjectId) {
                const portableRef = await this.copyRefs.findMappedHarnessRef(source.scopeProjectId, referenceType, sourceId);
                targetId = portableRef ? await this.copyRefs.resolveMappedLocalId(targetProjectId, portableRef) : null;
              }
              if (targetId) {
                reference.id = targetId;
                report.remappedReferences.push({ sourceId, targetId });
              } else if (zUuid(sourceId)) {
                enabled = false;
                config.enabled = false;
                report.disabled++;
              }
            }
            const failurePolicy =
              action.failurePolicy.kind === 'fallback'
                ? { ...action.failurePolicy, actionId: actionIds.get(action.failurePolicy.actionId) ?? action.failurePolicy.actionId }
                : structuredClone(action.failurePolicy);
            return { ...action, id: actionIds.get(action.id), enabled, config, failurePolicy, hookDefinitionId: undefined };
          }),
        );
        await hooks.createDefinition(
          {
            ownerType: 'agent',
            ownerId: copy.id,
            event: definition.event,
            resolution: definition.resolution,
            enabled: definition.enabled,
            order: definition.order,
            condition: structuredClone(definition.condition),
            revision: 1,
            migrationSource: null,
          },
          actions,
        );
        report.copied++;
      }
      return report;
    } catch (error) {
      await hooks.deleteOwner('agent', copy.id);
      throw error;
    }
  }

  /** Compensation hook for aggregate copies that fail after this copy linked. */
  async rollbackCopy(agentId: UUID): Promise<void> {
    await this.projectLink?.unlinkAgentFromAllProjects(agentId).catch(() => undefined);
    await this.agentRepository.deleteAgent(agentId);
  }
}

function zUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function omitRedactedOptions(value: unknown): unknown {
  if (typeof value === 'string' && value.includes('<redacted>')) return undefined;
  if (Array.isArray(value)) return value.map(omitRedactedOptions).filter((item) => item !== undefined);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .map(([key, item]) => [key, omitRedactedOptions(item)])
        .filter(([, item]) => item !== undefined),
    );
  }
  return value;
}
