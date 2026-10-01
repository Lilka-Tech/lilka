import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource, DeepPartial } from 'typeorm';
import { AgentKnowledgeLabBindingService } from '@/server/lilka/knowledge-labs/domain/services/agent-knowledge-lab-binding.service';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { CapabilityPermissionPolicyService } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ActionSurfaceConfigSchema } from '@/server/shared/types/action-surface';
import type { AdvisorPolicy } from '@/server/shared/types/advisor-policy';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectLinkContract } from '../contracts/project-link.contract';
import type { AgentEntity } from '../entities/agent.entity';
import { assertGenerationModelSelectable } from '../generation-model.policy';
import { assertCustomAgentIdentity, type NativeAgentMigrationOptions } from '../native-agent-identity.policy';
import { AgentRepository } from '../repositories/agent.repository';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
  acpProviderId?: string | null;
  fallbackAcpProviderIds?: UUID[];
  executionSequence?: ExecutionBackendEntry[];
};

/** Minimal shape of a tool-call permission input used for advisor scope validation. */
type ToolCallPermissionInput = {
  kind: ToolCallPermissionKind;
  advisorAgentId?: UUID | null;
  advisorPolicy?: AdvisorPolicy | null;
};

@Injectable()
export class CreateAgentUseCase {
  constructor(
    @InjectPinoLogger(CreateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    private readonly capabilityPermissions: CapabilityPermissionPolicyService,
    @Optional()
    @Inject(ProjectLinkContract)
    private readonly projectLink?: ProjectLinkContract,
    @Optional() private readonly knowledgeBindings?: AgentKnowledgeLabBindingService,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(data: AgentMutationData, options: NativeAgentMigrationOptions = {}): Promise<AgentEntity> {
    await assertGenerationModelSelectable(data.generationModelId as UUID | null | undefined, this.database);
    if (data.actionSurface !== undefined && data.actionSurface !== null) ActionSurfaceConfigSchema.parse(data.actionSurface);
    if (data.decisionGraph !== undefined && data.decisionGraph !== null) DecisionGraphV1Schema.parse(data.decisionGraph);
    return this.database ? serializeDataSourceWrite(this.database, () => this.executeCoordinated(data, options)) : this.executeCoordinated(data, options);
  }

  private async executeCoordinated(data: AgentMutationData, options: NativeAgentMigrationOptions = {}): Promise<AgentEntity> {
    if (!options.nativeIdentityMigration) assertCustomAgentIdentity(data);
    this.logger.info(`Creating agent with name ${data.name}`);

    await this.capabilityPermissions.assertSelectable(data.toolCallPermissions as never, data.scopeProjectId as string | null | undefined);
    await this.assertAdvisorPermissionsInScope(
      data.toolCallPermissions as ToolCallPermissionInput[] | undefined,
      data.scopeProjectId as UUID | null | undefined,
    );
    if (data.knowledgeLabIds !== undefined) {
      const bindings = this.knowledgeBindings;
      if (!bindings) throw new Error('Knowledge Lab binding service is unavailable');
      await bindings.validate(
        data.scopeProjectId as UUID | null | undefined,
        data.knowledgeLabIds as UUID[],
        (data.scopeType ?? AgentScopeType.GLOBAL) as AgentScopeType,
      );
    }
    let mutationData = data;
    if (data.name) {
      const agents = data.scopeProjectId ? await this.agentRepository.findByProjectId(data.scopeProjectId as UUID) : await this.agentRepository.findAllAgents();
      assertUniqueResourceName(
        'Agent',
        data.name,
        agents.filter((agent) => agent.scopeProjectId === (data.scopeProjectId ?? null)),
      );
      mutationData = { ...data, name: data.name.trim() };
    }
    const normalizedData = this.normalizeExecutionData({
      ...mutationData,
      description: typeof mutationData.description === 'string' ? mutationData.description.trim() : '',
    });
    const { modelId, acpProviderId, fallbackAcpProviderIds, ...agentData } = normalizedData;
    const graphData = await this.initialDecisionGraph(data, modelId);
    const agent = await this.agentRepository.createAgent({
      ...agentData,
      ...graphData,
      ...(modelId ? { model: { id: modelId } } : agentData.type === AgentType.ACP ? { model: null } : {}),
      ...(acpProviderId ? { acpProvider: { id: acpProviderId } } : {}),
      ...(fallbackAcpProviderIds !== undefined ? { fallbackAcpProviderIds } : {}),
    });

    if (data.knowledgeLabIds !== undefined) {
      const bindings = this.knowledgeBindings;
      if (!bindings) throw new Error('Knowledge Lab binding service is unavailable');
      try {
        await bindings.replace(agent, data.knowledgeLabIds as UUID[]);
      } catch (error) {
        await this.agentRepository.deleteAgent(agent.id as UUID);
        throw error;
      }
    }

    try {
      if (this.projectLink && agent.scopeProjectId) {
        await this.projectLink.linkAgentToProject(agent.scopeProjectId, agent.id as UUID);
      }
    } catch (error) {
      await this.projectLink?.unlinkAgentFromAllProjects(agent.id as UUID).catch(() => undefined);
      await this.agentRepository.deleteAgent(agent.id as UUID);
      throw error;
    }

    this.logger.info(`Agent ${agent.id} created`);
    return data.knowledgeLabIds !== undefined && this.knowledgeBindings ? this.agentRepository.findAgentById(agent.id as UUID) : agent;
  }

  private async initialDecisionGraph(data: AgentMutationData, modelId: string | null | undefined): Promise<Pick<AgentMutationData, 'decisionGraph'>> {
    if (data.decisionGraph !== undefined) return { decisionGraph: data.decisionGraph };
    if (!modelId || !this.database) return {};
    // System 1 agents (choice model) are born with the embedded single-Decision preset, which is
    // now the single source of truth (Decision Card v2 — the Workshop Engine was removed in Phase D).
    const model = await this.database.getRepository(ModelEntity).findOneBy({ id: modelId as UUID });
    if (model?.interactionKind !== 'choice') return {};
    return { decisionGraph: createSystemOneGraphPreset() };
  }

  /**
   * Validates advisor-kind permissions: each referenced advisor must exist and be in the SAME
   * project as this agent (globals are not eligible advisors). Duplicate references are
   * collapsed. Keeps the advisor executor's project boundary enforceable and avoids dangling
   * references.
   */
  private async assertAdvisorPermissionsInScope(permissions: ToolCallPermissionInput[] | undefined, scopeProjectId: UUID | null | undefined): Promise<void> {
    if (!permissions) return;
    const advisorIds = permissions.filter((p) => p.kind === ToolCallPermissionKind.ADVISOR).map((p) => p.advisorAgentId);
    const ids = [...new Set(advisorIds.filter((id): id is UUID => Boolean(id)))];
    if (ids.length === 0) return;
    const projectId = scopeProjectId ?? null;
    for (const id of ids) {
      let advisor: AgentEntity | null = null;
      try {
        advisor = await this.agentRepository.findAgentById(id);
      } catch {
        advisor = null;
      }
      if (!advisor) throw new Error(`Unknown advisor agent: ${id}`);
      // Same-project only: an advisor must belong to this agent's project (no globals, no cross-project).
      if ((advisor.scopeProjectId ?? null) !== projectId) {
        throw new Error(`Advisor "${advisor.name}" is not in this agent's project and cannot be granted as an advisor tool`);
      }
    }
  }

  /**
   * When the new `executionSequence` field is provided, derive `AgentType` from its
   * contents. Also populate the legacy fields (`model`, `acpProvider`, fallbacks) for
   * backward compatibility until they are removed in the cleanup phase.
   *
   * When `executionSequence` is NOT provided (legacy callers), convert the old-style
   * fields into an `executionSequence` so the unified field is always populated.
   */
  private normalizeExecutionData(data: AgentMutationData): AgentMutationData {
    if (data.executionSequence && data.executionSequence.length > 0) {
      // Derive AgentType from the sequence contents
      const hasAcp = data.executionSequence.some((e) => e.type === 'acp');
      const derivedType = hasAcp ? AgentType.ACP : AgentType.INTERNAL;

      // Populate legacy fields from the sequence for backward compat
      const acpEntries = data.executionSequence.filter((e) => e.type === 'acp');
      const modelEntries = data.executionSequence.filter((e) => e.type === 'model');

      return {
        ...data,
        type: data.type === AgentType.SYSTEM ? AgentType.SYSTEM : derivedType,
        modelId: (modelEntries[0]?.id as UUID | undefined) ?? null,
        fallbackModelIds: modelEntries.slice(1).map((entry) => entry.id as UUID),
        acpProviderId: (acpEntries[0]?.id as UUID | undefined) ?? null,
        fallbackAcpProviderIds: acpEntries.slice(1).map((entry) => entry.id as UUID),
      };
    }

    // Legacy path: build executionSequence from old fields
    const sequence: ExecutionBackendEntry[] = [];
    const isAcpIntent = data.type === AgentType.ACP || Boolean(data.acpProviderId) || Boolean(data.acpCommand);

    if (isAcpIntent) {
      if (data.acpProviderId) sequence.push({ type: 'acp', id: data.acpProviderId as UUID });
      for (const id of data.fallbackAcpProviderIds ?? []) {
        if (id) sequence.push({ type: 'acp', id });
      }
    }

    if (data.modelId) {
      sequence.push({ type: 'model', id: data.modelId as UUID });
      for (const id of (data.fallbackModelIds ?? []).filter(Boolean) as UUID[]) {
        if (id) sequence.push({ type: 'model', id });
      }
    }

    return {
      ...data,
      ...(isAcpIntent
        ? {
            type: AgentType.ACP,
            modelId: null,
            fallbackModelIds: [],
          }
        : {}),
      executionSequence: sequence,
    };
  }
}
