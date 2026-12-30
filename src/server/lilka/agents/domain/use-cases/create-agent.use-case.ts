import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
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
import { ProjectLinkContract } from '../contracts/project-link.contract';
import type { AgentEntity } from '../entities/agent.entity';
import { assertCustomAgentIdentity, type NativeAgentMigrationOptions } from '../native-agent-identity.policy';
import { AgentRepository } from '../repositories/agent.repository';
import { normalizeAgentCapabilityModes } from '../services/agent-capability-mode.policy';
import { normalizeAgentIoProfile } from '../services/agent-io-profile.policy';
import { AgentLilkaFreeDefaultService } from '../services/agent-lilka-free-default.service';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
  acpProviderId?: string | null;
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
    @Optional() private readonly lilkaFreeDefaults?: AgentLilkaFreeDefaultService,
    @Optional() @InjectDataSource() private readonly database?: DataSource,
    @Optional() private readonly modelsRepository?: ModelsRepository,
  ) {}

  async execute(data: AgentMutationData, options: NativeAgentMigrationOptions = {}): Promise<AgentEntity> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.executeCoordinated(data, options)) : this.executeCoordinated(data, options);
  }

  private async executeCoordinated(input: AgentMutationData, options: NativeAgentMigrationOptions = {}): Promise<AgentEntity> {
    if (!options.nativeIdentityMigration) assertCustomAgentIdentity(input);
    if (input.scopeType === AgentScopeType.GLOBAL && input.scopeProjectId) {
      throw new BadRequestException('A global agent cannot have a project scope');
    }
    const scopeProjectId = input.scopeProjectId ?? null;
    const data = {
      ...input,
      scopeProjectId: scopeProjectId as UUID | null,
      scopeType: input.scopeType ?? (scopeProjectId && input.type !== AgentType.SYSTEM ? AgentScopeType.PROJECT : AgentScopeType.GLOBAL),
    };
    this.logger.info(`Creating agent with name ${data.name}`);
    const ioProfile = normalizeAgentIoProfile(data.ioProfile);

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
    let normalizedData = normalizeAgentCapabilityModes(
      this.normalizeExecutionData({
        ...mutationData,
        ...(ioProfile !== undefined ? { ioProfile } : {}),
        ...(mutationData.capabilityModels !== undefined ? { capabilityModels: normalizeAgentCapabilityModels(mutationData.capabilityModels) } : {}),
        description: typeof mutationData.description === 'string' ? mutationData.description.trim() : '',
      }),
    );
    const effectiveCognitiveKind = await this.resolveCreateCognitiveKind(input.cognitiveKind, normalizedData);
    normalizedData = this.applyCreateCognitiveKindRules(effectiveCognitiveKind, normalizedData);
    const lilkaFreeSequence = await this.lilkaFreeDefaults?.defaultExecutionSequenceIfEligible(normalizedData);
    if (lilkaFreeSequence?.length) {
      normalizedData = this.normalizeExecutionData({
        ...normalizedData,
        executionSequence: lilkaFreeSequence,
      });
    }
    const { modelId, acpProviderId, ...agentData } = normalizedData;
    const agent = await this.agentRepository.createAgent({
      ...agentData,
      ...(modelId ? { model: { id: modelId } } : agentData.type === AgentType.ACP ? { model: null } : {}),
      ...(acpProviderId ? { acpProvider: { id: acpProviderId } } : {}),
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
    if (data.executionSequence !== undefined) {
      return this.normalizeExplicitExecutionSequence(data, data.executionSequence);
    }
    return this.normalizeLegacyExecutionData(data);
  }

  private normalizeExplicitExecutionSequence(data: AgentMutationData, executionSequence: ExecutionBackendEntry[]): AgentMutationData {
    if (!isValidAgentExecutionSequence(executionSequence)) {
      throw new BadRequestException(ACP_FALLBACK_UNSUPPORTED_ERROR);
    }
    const acpEntry = executionSequence.find((entry) => entry.type === 'acp');
    const modelEntries = executionSequence.filter((entry) => entry.type === 'model');
    const derivedType = acpEntry ? AgentType.ACP : AgentType.INTERNAL;
    const primaryModel = modelEntries[0];

    return {
      ...data,
      type: data.type === AgentType.SYSTEM ? AgentType.SYSTEM : derivedType,
      modelId: primaryModel ? (primaryModel.id as UUID) : null,
      fallbackModelIds: modelEntries.slice(1).map((entry) => entry.id as UUID),
      acpProviderId: acpEntry ? (acpEntry.id as UUID) : null,
    };
  }

  private normalizeLegacyExecutionData(data: AgentMutationData): AgentMutationData {
    const fallbackIds = (data.fallbackModelIds ?? []).filter(Boolean) as UUID[];
    const isAcpIntent = data.type === AgentType.ACP || Boolean(data.acpProviderId) || Boolean(data.acpCommand);
    const hasModelIntent = Boolean(data.modelId) || fallbackIds.length > 0;
    if (isAcpIntent && hasModelIntent) {
      throw new BadRequestException(ACP_FALLBACK_UNSUPPORTED_ERROR);
    }
    if (isAcpIntent) {
      return {
        ...data,
        type: AgentType.ACP,
        modelId: null,
        fallbackModelIds: [],
        executionSequence: data.acpProviderId ? [{ type: 'acp', id: data.acpProviderId as UUID }] : [],
      };
    }
    return {
      ...data,
      executionSequence: this.buildLegacyModelSequence(data.modelId, fallbackIds),
    };
  }

  private buildLegacyModelSequence(modelId: string | null | undefined, fallbackIds: readonly UUID[]): ExecutionBackendEntry[] {
    if (!modelId) return [];
    return [{ type: 'model', id: modelId as UUID }, ...fallbackIds.map((id) => ({ type: 'model' as const, id }))];
  }

  private async resolveCreateCognitiveKind(requested: AgentCognitiveKind | undefined, data: AgentMutationData): Promise<AgentCognitiveKind> {
    const sequence = data.executionSequence ?? [];
    const primaryModelId = sequence[0]?.type === 'model' ? sequence[0].id : data.modelId;
    if (requested === AgentCognitiveKind.SYSTEM_1) {
      if (
        data.type === AgentType.ACP ||
        data.type === AgentType.ACP_DIRECT ||
        data.type === AgentType.SYSTEM ||
        Boolean(data.acpProviderId) ||
        Boolean(data.acpCommand?.trim()) ||
        sequence.some((entry) => entry.type === 'acp')
      ) {
        throw new BadRequestException('System 1 agents cannot use ACP or system execution backends.');
      }
      if (this.modelsRepository) {
        for (const entry of sequence) {
          if (entry.type !== 'model') continue;
          const model = await this.modelsRepository.findById(entry.id);
          if (model && model.interactionKind !== 'choice') {
            throw new BadRequestException('System 1 agents only support choice decision models.');
          }
        }
      }
      return AgentCognitiveKind.SYSTEM_1;
    }

    if (this.modelsRepository && primaryModelId) {
      const model = await this.modelsRepository.findById(primaryModelId);
      if (model?.interactionKind === 'choice') {
        if (requested === AgentCognitiveKind.SYSTEM_2) {
          throw new BadRequestException('System 2 agents cannot use a choice model as their primary executor.');
        }
        return AgentCognitiveKind.SYSTEM_1;
      }
    }
    return AgentCognitiveKind.SYSTEM_2;
  }

  private applyCreateCognitiveKindRules(cognitiveKind: AgentCognitiveKind, data: AgentMutationData): AgentMutationData {
    if (cognitiveKind !== AgentCognitiveKind.SYSTEM_1) {
      return { ...data, cognitiveKind: AgentCognitiveKind.SYSTEM_2 };
    }
    return {
      ...data,
      cognitiveKind: AgentCognitiveKind.SYSTEM_1,
      type: AgentType.INTERNAL,
      injectSkillMarkdown: false,
      injectKnowledgeContext: false,
      generativeUiEnabled: false,
      injectProjectMemory: false,
      injectUserMemory: false,
      temperature: null,
      topP: null,
      frequencyPenalty: null,
      presencePenalty: null,
      reasoningEffort: null,
      ioProfile: null,
      capabilityModels: null,
      knowledgeLabIds: [],
    };
  }
}
