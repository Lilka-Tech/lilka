import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, DeepPartial } from 'typeorm';
import { AgentKnowledgeLabBindingService } from '@/server/lilka/knowledge-labs/domain/services/agent-knowledge-lab-binding.service';
import { CapabilityPermissionPolicyService } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import { assertUniqueResourceName } from '@/server/shared/domain/resource-name-uniqueness';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import type { AgentEntity } from '../entities/agent.entity';
import { assertAgentIdentityUpdate, type NativeAgentMigrationOptions } from '../native-agent-identity.policy';
import { AgentRepository } from '../repositories/agent.repository';
import { normalizeAgentCapabilityModes } from '../services/agent-capability-mode.policy';
import { normalizeAgentIoProfile } from '../services/agent-io-profile.policy';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
  acpProviderId?: string | null;
  fallbackAcpProviderIds?: UUID[] | DeepPartial<UUID[]>;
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

    const changesIdentity = [
      'name',
      'type',
      'scopeType',
      'scopeProjectId',
      'executionSequence',
      'modelId',
      'fallbackModelIds',
      'acpProviderId',
      'fallbackAcpProviderIds',
    ].some((key) => data[key as keyof AgentMutationData] !== undefined);
    const identity = changesIdentity ? await this.agentRepository.findAgentById(id) : null;
    if (identity && !options.nativeIdentityMigration) assertAgentIdentityUpdate(identity, data);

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
    const { modelId, acpProviderId, fallbackAcpProviderIds, ...agentData } = normalizedData;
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
      ...(fallbackAcpProviderIds !== undefined ? { fallbackAcpProviderIds } : {}),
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
    // Normalize partial legacy backend edits against the latest persisted sequence.
    // An unrelated patch must never replace backends; an explicit sequence always wins.
    const legacyCommandAcp = data.executionSequence === undefined && data.type === AgentType.ACP && Boolean(data.acpCommand);
    const changesModel = data.modelId !== undefined || data.fallbackModelIds !== undefined;
    const changesAcp = data.acpProviderId !== undefined || data.fallbackAcpProviderIds !== undefined;
    if (data.executionSequence === undefined && (changesModel || changesAcp)) {
      let sequence: ExecutionBackendEntry[] = [...(current?.executionSequence ?? [])];
      if (!sequence.length) {
        if (current?.acpProvider?.id) sequence.push({ type: 'acp', id: current.acpProvider.id });
        for (const id of current?.fallbackAcpProviderIds ?? []) sequence.push({ type: 'acp', id });
        if (current?.model?.id) sequence.push({ type: 'model', id: current.model.id });
        for (const id of current?.fallbackModelIds ?? []) sequence.push({ type: 'model', id });
      }
      for (const kind of ['acp', 'model'] as const) {
        if (!(kind === 'model' ? changesModel : changesAcp)) continue;
        const existing = sequence.filter((entry) => entry.type === kind);
        const requestedId = kind === 'model' ? data.modelId : data.acpProviderId;
        const requestedFallbacks = kind === 'model' ? data.fallbackModelIds : data.fallbackAcpProviderIds;
        const primary = requestedId === undefined ? existing[0]?.id : requestedId;
        const fallbacks = requestedFallbacks === undefined ? existing.slice(1).map((entry) => entry.id) : (requestedFallbacks as UUID[]);
        const replacement: ExecutionBackendEntry[] = primary
          ? [...new Set([primary, ...fallbacks])].map((id) => existing.find((entry) => entry.id === id) ?? { type: kind, id: id as UUID })
          : [];
        const lastPosition = sequence.map((entry) => entry.type).lastIndexOf(kind);
        let replacementIndex = 0;
        sequence = sequence.flatMap((entry, index) => {
          if (entry.type !== kind) return [entry];
          const next = replacement[replacementIndex++];
          const entries = next ? [next] : [];
          if (index === lastPosition) entries.push(...replacement.slice(replacementIndex));
          return entries;
        });
        if (lastPosition < 0) sequence.push(...replacement);
      }
      data = { ...data, executionSequence: sequence };
    }
    if (data.executionSequence !== undefined) {
      const sequence = data.executionSequence as ExecutionBackendEntry[];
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

      // Populate legacy fields from the sequence for backward compat
      const acpEntries = sequence.filter((e) => e.type === 'acp');
      const modelEntries = sequence.filter((e) => e.type === 'model');

      return {
        ...data,
        type: data.type === AgentType.SYSTEM ? AgentType.SYSTEM : legacyCommandAcp ? AgentType.ACP : derivedType,
        modelId: modelEntries[0]?.id ?? null,
        fallbackModelIds: modelEntries.slice(1).map((e) => e.id),
        acpProviderId: acpEntries[0]?.id ?? null,
        fallbackAcpProviderIds: acpEntries.slice(1).map((e) => e.id),
      };
    }

    // Unrelated patches preserve the effective configuration.
    return data;
  }
}
