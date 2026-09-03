import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentKnowledgeLabBindingService } from '@/server/lilka/knowledge-labs/domain/services/agent-knowledge-lab-binding.service';
import { assertUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { CapabilityPermissionPolicyService } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
  acpProviderId?: string | null;
  fallbackAcpProviderIds?: UUID[] | DeepPartial<UUID[]>;
  executionSequence?: ExecutionBackendEntry[] | DeepPartial<ExecutionBackendEntry[]>;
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
  ) {}

  async execute(id: UUID, data: AgentMutationData): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);

    const currentForPermissions = data.toolCallPermissions ? await this.agentRepository.findAgentById(id) : null;
    await this.capabilityPermissions.assertSelectable(
      data.toolCallPermissions as never,
      (data.scopeProjectId ?? currentForPermissions?.scopeProjectId) as string | null | undefined,
    );
    let mutationData = data;
    if (data.name) {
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
    const normalizedData = this.normalizeExecutionData(mutationData);
    const { modelId, acpProviderId, fallbackAcpProviderIds, ...agentData } = normalizedData;
    const { knowledgeLabIds, ...persistedAgentData } = agentData;
    let agent = await this.agentRepository.updateAgent(id, {
      ...persistedAgentData,
      ...(modelId !== undefined ? { model: modelId ? { id: modelId } : null } : {}),
      ...(acpProviderId !== undefined ? { acpProvider: acpProviderId ? { id: acpProviderId } : null } : {}),
      ...(fallbackAcpProviderIds !== undefined ? { fallbackAcpProviderIds } : {}),
    });

    if (knowledgeLabIds !== undefined) {
      if (!this.knowledgeBindings) throw new Error('Knowledge Lab binding service is unavailable');
      await this.knowledgeBindings.replace(agent, knowledgeLabIds as UUID[]);
      agent = await this.agentRepository.findAgentById(id);
    }

    this.logger.info(`Agent with id ${id} updated`);
    return agent;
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
