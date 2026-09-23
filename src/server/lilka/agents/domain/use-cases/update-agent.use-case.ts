import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, DeepPartial } from 'typeorm';
import { AgentKnowledgeLabBindingService } from '@/server/lilka/knowledge-labs/domain/services/agent-knowledge-lab-binding.service';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { CapabilityPermissionPolicyService } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import type { AgentEntity } from '../entities/agent.entity';
import { DecisionEngineEntity } from '../entities/decision-engine.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { assertAgentIdentityUpdate, type NativeAgentMigrationOptions } from '../native-agent-identity.policy';
import { AgentRepository } from '../repositories/agent.repository';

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
    if (data.decisionGraph !== undefined && data.decisionGraph !== null) DecisionGraphV1Schema.parse(data.decisionGraph);
    return this.database
      ? serializeDataSourceWrite(this.database, () => this.executeCoordinated(id, data, options))
      : this.executeCoordinated(id, data, options);
  }

  private async executeCoordinated(id: UUID, data: AgentMutationData, options: NativeAgentMigrationOptions = {}): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);

    const changesIdentity = ['name', 'type', 'scopeType', 'scopeProjectId', 'executionSequence', 'decisionEngineId', 'decisionGraph'].some(
      (key) => data[key as keyof AgentMutationData] !== undefined,
    );
    const identity = changesIdentity ? await this.agentRepository.findAgentById(id) : null;
    if (data.decisionGraph !== undefined && identity?.decisionEngineId && data.decisionEngineId === undefined && !options.nativeIdentityMigration) {
      throw new BadRequestException('Edite o fluxo na engine do Workshop ou escolha outra engine para este Agent');
    }
    if (identity && !options.nativeIdentityMigration) assertAgentIdentityUpdate(identity, data);

    const needsCurrent =
      Boolean(data.toolCallPermissions) || data.scopeProjectId !== undefined || data.scopeType !== undefined || data.knowledgeLabIds !== undefined;
    const currentForPermissions = needsCurrent ? await this.agentRepository.findAgentById(id) : null;
    const targetScopeType = (data.scopeType ?? currentForPermissions?.scopeType ?? AgentScopeType.GLOBAL) as AgentScopeType;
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
    if (mutationData.decisionEngineId && this.database) {
      const targetModelId = (mutationData.executionSequence as ExecutionBackendEntry[] | undefined)?.find((entry) => entry.type === 'model')?.id ?? identity?.model?.id;
      const targetModel = targetModelId ? await this.database.getRepository(ModelEntity).findOneBy({ id: targetModelId as UUID }) : null;
      if (targetModel?.interactionKind !== 'choice') throw new BadRequestException('Engine de decisão exige um modelo System 1');
      const engine = await this.database.getRepository(DecisionEngineEntity).findOneBy({ id: String(mutationData.decisionEngineId) });
      if (!engine || (engine.projectId !== null && engine.projectId !== (identity?.scopeProjectId ?? currentForPermissions?.scopeProjectId ?? null))) {
        throw new BadRequestException('Engine de decisão indisponível neste projeto');
      }
      mutationData = { ...mutationData, decisionGraph: structuredClone(engine.graph) };
    }
    const normalizedData = this.normalizeExecutionData(mutationData);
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
   * When `executionSequence` is NOT provided (legacy callers), pass through as-is —
   * the existing fields remain authoritative for legacy API consumers.
   */
  private normalizeExecutionData(data: AgentMutationData): AgentMutationData {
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
        type: data.type === AgentType.SYSTEM ? AgentType.SYSTEM : derivedType,
        modelId: modelEntries[0]?.id ?? null,
        fallbackModelIds: modelEntries.slice(1).map((e) => e.id),
        acpProviderId: acpEntries[0]?.id ?? null,
        fallbackAcpProviderIds: acpEntries.slice(1).map((e) => e.id),
      };
    }

    // Legacy path: pass through without mutual exclusion normalization.
    // If legacy callers provide both model and ACP fields, they coexist.
    return data;
  }
}
