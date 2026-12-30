import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, DeepPartial } from 'typeorm';
import { AgentKnowledgeLabBindingService } from '@/server/lilka/knowledge-labs/domain/services/agent-knowledge-lab-binding.service';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { CapabilityPermissionPolicyService } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import { assertUniqueResourceName } from '@/server/shared/domain/resource-name-uniqueness';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import { ACP_FALLBACK_UNSUPPORTED_ERROR, type ExecutionBackendEntry, isValidAgentExecutionSequence } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { normalizeAgentCapabilityModels } from '@/shared/models/capability-defaults.schema';
import type { AgentEntity } from '../entities/agent.entity';
import { assertAgentIdentityUpdate, type NativeAgentMigrationOptions } from '../native-agent-identity.policy';
import { AgentRepository } from '../repositories/agent.repository';
import { normalizeAgentCapabilityModes } from '../services/agent-capability-mode.policy';
import { normalizeAgentIoProfile } from '../services/agent-io-profile.policy';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
  acpProviderId?: string | null;
  executionSequence?: ExecutionBackendEntry[] | DeepPartial<ExecutionBackendEntry[]>;
};

/** Minimal shape of a tool-call permission input used for advisor scope validation. */
type ToolCallPermissionInput = {
  kind: ToolCallPermissionKind;
  advisorAgentId?: UUID | null;
  advisorPolicy?: AdvisorPolicy | null;
};

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    @InjectPinoLogger(UpdateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly capabilityPermissions: CapabilityPermissionPolicyService = {
      assertSelectable: async () => undefined,
    } as unknown as CapabilityPermissionPolicyService,
    @Optional() private readonly knowledgeBindings?: AgentKnowledgeLabBindingService,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
    @Optional() private readonly modelsRepository?: ModelsRepository,
  ) {}

  async execute(id: UUID, data: AgentMutationData, options: NativeAgentMigrationOptions = {}): Promise<AgentEntity> {
    return this.database
      ? serializeDataSourceWrite(this.database, () => this.executeCoordinated(id, data, options))
      : this.executeCoordinated(id, data, options);
  }

  private async executeCoordinated(id: UUID, input: AgentMutationData, options: NativeAgentMigrationOptions = {}): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);
    let data = input;
    const ioProfile = normalizeAgentIoProfile(data.ioProfile);
    if (ioProfile !== undefined) data = { ...data, ioProfile };
    if (data.capabilityModels !== undefined) {
      data = { ...data, capabilityModels: normalizeAgentCapabilityModels(data.capabilityModels as Record<string, string | null | undefined> | null) };
    }

    const changesIdentity = [
      'name',
      'type',
      'cognitiveKind',
      'scopeType',
      'scopeProjectId',
      'executionSequence',
      'modelId',
      'fallbackModelIds',
      'acpProviderId',
    ].some((key) => data[key as keyof AgentMutationData] !== undefined);
    const identity = changesIdentity ? await this.agentRepository.findAgentById(id) : null;
    if (identity && !options.nativeIdentityMigration) assertAgentIdentityUpdate(identity, data);

    const targetCognitiveKind = (data.cognitiveKind ?? identity?.cognitiveKind ?? AgentCognitiveKind.SYSTEM_2) as AgentCognitiveKind;
    const switchingCognitiveKind = Boolean(data.cognitiveKind && identity && data.cognitiveKind !== (identity.cognitiveKind ?? AgentCognitiveKind.SYSTEM_2));
    if (switchingCognitiveKind && identity && (identity.type === AgentType.ACP_DIRECT || Boolean(identity.managedAcpProviderId))) {
      throw new BadRequestException('Managed direct ACP agents cannot switch cognitive mode.');
    }
    if (switchingCognitiveKind) {
      data = await this.applyCognitiveKindSwitchDefaults(data, targetCognitiveKind, identity);
    }
    await this.assertUpdateCognitiveBackendCompatibility(data, targetCognitiveKind, identity);

    const needsCurrent =
      Boolean(data.toolCallPermissions) || data.scopeProjectId !== undefined || data.scopeType !== undefined || data.knowledgeLabIds !== undefined;
    const currentForPermissions = needsCurrent ? await this.agentRepository.findAgentById(id) : null;
    const scopedProjectId = data.scopeProjectId !== undefined ? data.scopeProjectId : currentForPermissions?.scopeProjectId;
    // Older desktop creates set project identity while retaining the global DB default.
    const targetScopeType = (data.scopeType ??
      (scopedProjectId && currentForPermissions?.type !== AgentType.SYSTEM ? AgentScopeType.PROJECT : currentForPermissions?.scopeType) ??
      AgentScopeType.GLOBAL) as AgentScopeType;
    const targetProjectId =
      targetScopeType === AgentScopeType.GLOBAL ? null : data.scopeProjectId !== undefined ? data.scopeProjectId : currentForPermissions?.scopeProjectId;
    const scopeChanged =
      (data.scopeProjectId !== undefined || data.scopeType !== undefined) &&
      (targetProjectId !== currentForPermissions?.scopeProjectId || targetScopeType !== currentForPermissions?.scopeType);
    const existingToolIds = new Set(
      (currentForPermissions?.toolCallPermissions ?? [])
        .filter((permission) => permission.kind === ToolCallPermissionKind.TOOL)
        .map((permission) => permission.toolId),
    );
    const requestedPermissions = data.toolCallPermissions ?? (scopeChanged ? currentForPermissions?.toolCallPermissions : undefined);
    // Existing unavailable associations must remain removable. A scope transition,
    // however, must revalidate every retained tool against the destination project.
    const permissionsToValidate = scopeChanged
      ? requestedPermissions
      : requestedPermissions?.filter((permission) => permission.kind !== ToolCallPermissionKind.TOOL || !existingToolIds.has(permission.toolId as UUID));
    await this.capabilityPermissions.assertSelectable(permissionsToValidate as never, targetProjectId as string | null | undefined);
    await this.assertAdvisorPermissionsInScope(id, requestedPermissions as ToolCallPermissionInput[] | undefined, targetProjectId as UUID | null | undefined);
    let mutationData = data;
    if (data.name !== undefined) {
      const current = await this.agentRepository.findAgentById(id);
      const agents = current.scopeProjectId
        ? await this.agentRepository.findByProjectId(current.scopeProjectId as UUID)
        : await this.agentRepository.findAllAgents();
      assertUniqueResourceName(
        'Agent',
        data.name,
        agents.filter((agent) => agent.scopeProjectId === (current.scopeProjectId ?? null)),
        id,
      );
      mutationData = { ...data, name: data.name.trim() };
    }
    const normalizedData = normalizeAgentCapabilityModes(
      this.normalizeExecutionData(
        {
          ...mutationData,
        },
        identity,
      ),
    );
    // Backend selection must not turn a system-owned agent into an ordinary one.
    if (identity?.type === AgentType.SYSTEM && !options.nativeIdentityMigration) normalizedData.type = AgentType.SYSTEM;
    const { modelId, acpProviderId, ...agentData } = normalizedData;
    const { knowledgeLabIds, scopeProjectId, scopeType, ...persistedAgentData } = agentData;
    const reconciledLabIds = knowledgeLabIds !== undefined ? (knowledgeLabIds as UUID[]) : scopeChanged ? [] : undefined;
    if ((scopeChanged || reconciledLabIds !== undefined) && !this.knowledgeBindings) {
      throw new Error('Knowledge Lab binding service is unavailable');
    }
    const bindings = this.knowledgeBindings;
    if (reconciledLabIds !== undefined) {
      await bindings?.validate(targetProjectId as UUID | null | undefined, reconciledLabIds, targetScopeType);
    }
    let agent = await this.agentRepository.updateAgent(id, {
      ...persistedAgentData,
      ...(modelId !== undefined ? { model: modelId ? { id: modelId } : null } : {}),
      ...(acpProviderId !== undefined ? { acpProvider: acpProviderId ? { id: acpProviderId } : null } : {}),
    });

    if (scopeChanged) {
      await bindings?.replaceWithScope(id, targetProjectId as UUID | null | undefined, targetScopeType, reconciledLabIds ?? []);
      agent = await this.agentRepository.findAgentById(id);
    } else if (reconciledLabIds !== undefined) {
      await bindings?.replace(agent, reconciledLabIds);
      agent = await this.agentRepository.findAgentById(id);
    }

    this.logger.info(`Agent with id ${id} updated`);
    return agent;
  }

  /**
   * Validates advisor-kind permissions: each referenced advisor must exist, must NOT be the
   * agent itself, and must be in the SAME target project (globals are not eligible advisors).
   * Keeps the advisor executor's project boundary enforceable and avoids dangling/foreign refs.
   */
  private async assertAdvisorPermissionsInScope(
    agentId: UUID,
    permissions: ToolCallPermissionInput[] | undefined,
    scopeProjectId: UUID | null | undefined,
  ): Promise<void> {
    if (!permissions) return;
    const advisorIds = permissions.filter((p) => p.kind === ToolCallPermissionKind.ADVISOR).map((p) => p.advisorAgentId);
    const ids = [...new Set(advisorIds.filter((id): id is UUID => Boolean(id)))];
    if (ids.length === 0) return;
    const projectId = scopeProjectId ?? null;
    for (const id of ids) {
      if (id === agentId) throw new Error('An agent cannot be granted itself as an advisor');
      let advisor: AgentEntity | null = null;
      try {
        advisor = await this.agentRepository.findAgentById(id);
      } catch {
        advisor = null;
      }
      if (!advisor) throw new Error(`Unknown advisor agent: ${id}`);
      if ((advisor.scopeProjectId ?? null) !== projectId) {
        throw new Error(`Advisor "${advisor.name}" is not in this agent's project and cannot be granted as an advisor tool`);
      }
    }
  }

  /**
   * When the new `executionSequence` field is provided, derive `AgentType` from its
   * contents and also populate the legacy fields for backward compatibility.
   *
   * Partial legacy backend patches are merged into the current canonical sequence.
   * Unrelated patches leave backend configuration untouched.
   */
  private normalizeExecutionData(input: AgentMutationData, current?: AgentEntity | null): AgentMutationData {
    let data = input;
    const isManagedDirectAcp = current?.type === AgentType.ACP_DIRECT || Boolean(current?.managedAcpProviderId);
    if (isManagedDirectAcp && current) {
      const requestedSequence = data.executionSequence as ExecutionBackendEntry[] | undefined;
      const requestedAcpId = requestedSequence?.[0]?.type === 'acp' ? requestedSequence[0].id : data.acpProviderId;
      const triesToMixOrSwitch =
        Boolean(data.modelId) ||
        Boolean((data.fallbackModelIds as UUID[] | undefined)?.filter(Boolean).length) ||
        (requestedSequence !== undefined &&
          (requestedSequence.length !== 1 ||
            requestedSequence[0]?.type !== 'acp' ||
            (current.managedAcpProviderId && requestedSequence[0].id !== current.managedAcpProviderId))) ||
        (requestedAcpId && current.managedAcpProviderId && requestedAcpId !== current.managedAcpProviderId);
      if (triesToMixOrSwitch) {
        throw new BadRequestException(ACP_FALLBACK_UNSUPPORTED_ERROR);
      }
      if (requestedSequence !== undefined || data.acpProviderId !== undefined) {
        const providerId = (current.managedAcpProviderId ?? current.acpProvider?.id) as UUID | undefined;
        return {
          ...data,
          type: AgentType.ACP_DIRECT,
          modelId: null,
          fallbackModelIds: [],
          acpProviderId: providerId ?? null,
          executionSequence: providerId ? [{ type: 'acp', id: providerId }] : current.executionSequence,
        };
      }
    }
    const legacyCommandAcp = data.executionSequence === undefined && data.type === AgentType.ACP && Boolean(data.acpCommand);
    const changesModel = data.modelId !== undefined || data.fallbackModelIds !== undefined;
    const changesAcp = data.acpProviderId !== undefined || legacyCommandAcp;
    if (data.executionSequence === undefined && (changesModel || changesAcp)) {
      const requestedModel = Boolean(data.modelId) || Boolean((data.fallbackModelIds as UUID[] | undefined)?.filter(Boolean).length);
      const requestedAcp = Boolean(data.acpProviderId) || legacyCommandAcp;
      if (requestedAcp && requestedModel) {
        throw new BadRequestException(ACP_FALLBACK_UNSUPPORTED_ERROR);
      }

      if (changesAcp && !changesModel) {
        const sequence: ExecutionBackendEntry[] = data.acpProviderId ? [{ type: 'acp', id: data.acpProviderId as UUID }] : [];
        data = { ...data, executionSequence: sequence };
      } else if (changesModel) {
        const existingModelEntries = (current?.executionSequence ?? []).filter((entry) => entry.type === 'model');
        if (!existingModelEntries.length && current?.model?.id) {
          existingModelEntries.push({ type: 'model', id: current.model.id });
          for (const fallbackId of current.fallbackModelIds ?? []) existingModelEntries.push({ type: 'model', id: fallbackId });
        }
        const primary = data.modelId === undefined ? existingModelEntries[0]?.id : data.modelId;
        const requestedFallbacks =
          data.fallbackModelIds === undefined ? existingModelEntries.slice(1).map((entry) => entry.id) : (data.fallbackModelIds as UUID[]);
        const currentIsAcp = (current?.executionSequence?.[0]?.type === 'acp' || Boolean(current?.acpProvider?.id)) && !existingModelEntries.length;
        if (currentIsAcp && data.modelId === undefined && requestedFallbacks.length > 0) {
          throw new BadRequestException(ACP_FALLBACK_UNSUPPORTED_ERROR);
        }
        const sequence: ExecutionBackendEntry[] = primary
          ? [...new Set([primary, ...requestedFallbacks.filter(Boolean)])].map(
              (entryId) => existingModelEntries.find((entry) => entry.id === entryId) ?? { type: 'model' as const, id: entryId as UUID },
            )
          : [];
        data = { ...data, executionSequence: sequence };
      }
    }
    if (data.executionSequence !== undefined) {
      const sequence = data.executionSequence as ExecutionBackendEntry[];
      if (!isValidAgentExecutionSequence(sequence)) {
        throw new BadRequestException(ACP_FALLBACK_UNSUPPORTED_ERROR);
      }
      const hasAcp = sequence.some((e) => e.type === 'acp');

      // When sequence is empty, respect explicitly-provided type rather than forcing INTERNAL.
      const derivedType =
        sequence.length === 0
          ? data.type && data.type !== AgentType.SYSTEM
            ? (data.type as AgentType)
            : AgentType.INTERNAL
          : hasAcp
            ? AgentType.ACP
            : AgentType.INTERNAL;

      const acpEntry = sequence.find((e) => e.type === 'acp');
      const modelEntries = sequence.filter((e) => e.type === 'model');

      return {
        ...data,
        type: data.type === AgentType.SYSTEM ? AgentType.SYSTEM : legacyCommandAcp ? AgentType.ACP : derivedType,
        modelId: modelEntries[0]?.id ?? null,
        fallbackModelIds: modelEntries.slice(1).map((e) => e.id),
        acpProviderId: acpEntry?.id ?? null,
      };
    }

    // Unrelated patches preserve the effective configuration.
    return data;
  }

  private async applyCognitiveKindSwitchDefaults(
    data: AgentMutationData,
    targetKind: AgentCognitiveKind,
    identity: AgentEntity | null,
  ): Promise<AgentMutationData> {
    const hasExplicitBackend = data.executionSequence !== undefined || data.modelId !== undefined || data.acpProviderId !== undefined;
    if (targetKind === AgentCognitiveKind.SYSTEM_1) {
      return {
        ...data,
        cognitiveKind: AgentCognitiveKind.SYSTEM_1,
        type: AgentType.INTERNAL,
        ...(!hasExplicitBackend ? { executionSequence: [], modelId: null, fallbackModelIds: [] } : {}),
        acpProviderId: null,
        acpCommand: null,
        acpArgs: null,
        acpOptions: null,
        capabilityModels: null,
        ioProfile: null,
        temperature: null,
        topP: null,
        frequencyPenalty: null,
        presencePenalty: null,
        reasoningEffort: null,
        injectSkillMarkdown: false,
        injectKnowledgeContext: false,
        generativeUiEnabled: false,
        injectProjectMemory: false,
        injectUserMemory: false,
        ...(this.knowledgeBindings ? { knowledgeLabIds: [] } : {}),
      };
    }
    const primaryIsChoice = identity?.model?.interactionKind === 'choice';
    return {
      ...data,
      cognitiveKind: AgentCognitiveKind.SYSTEM_2,
      ...(!hasExplicitBackend && primaryIsChoice ? { executionSequence: [], modelId: null, fallbackModelIds: [] } : {}),
    };
  }

  private async assertUpdateCognitiveBackendCompatibility(
    data: AgentMutationData,
    targetKind: AgentCognitiveKind,
    identity: AgentEntity | null,
  ): Promise<void> {
    const changesBackend =
      data.executionSequence !== undefined || data.modelId !== undefined || data.acpProviderId !== undefined || data.acpCommand !== undefined;
    if (!changesBackend && !data.cognitiveKind) return;
    const sequence = data.executionSequence as ExecutionBackendEntry[] | undefined;
    if (targetKind === AgentCognitiveKind.SYSTEM_1) {
      const hasAcp =
        data.type === AgentType.ACP ||
        data.type === AgentType.ACP_DIRECT ||
        Boolean(data.acpProviderId) ||
        Boolean(data.acpCommand?.trim()) ||
        Boolean(sequence?.some((entry) => entry.type === 'acp'));
      if (hasAcp) {
        throw new BadRequestException('System 1 agents cannot use ACP execution backends.');
      }
      if (!this.modelsRepository) return;
      const modelIds = sequence ? sequence.filter((entry) => entry.type === 'model').map((entry) => entry.id) : data.modelId ? [data.modelId] : [];
      for (const modelId of modelIds) {
        const model = await this.modelsRepository.findById(modelId);
        if (model && model.interactionKind !== 'choice') {
          throw new BadRequestException('System 1 agents only support choice decision models.');
        }
      }
      return;
    }

    if (!this.modelsRepository || !changesBackend) return;
    const primaryModelId = sequence ? (sequence[0]?.type === 'model' ? sequence[0].id : null) : data.modelId;
    if (!primaryModelId) return;
    if (data.cognitiveKind === AgentCognitiveKind.SYSTEM_2 || (identity?.cognitiveKind ?? AgentCognitiveKind.SYSTEM_2) === AgentCognitiveKind.SYSTEM_2) {
      const model = await this.modelsRepository.findById(primaryModelId);
      if (model?.interactionKind === 'choice') {
        throw new BadRequestException('System 2 agents cannot use a choice model as their primary executor.');
      }
    }
  }
}
