import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ProjectLinkContract } from '../contracts/project-link.contract';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
  acpProviderId?: string | null;
  fallbackAcpProviderIds?: UUID[];
};

@Injectable()
export class CreateAgentUseCase {
  constructor(
    @InjectPinoLogger(CreateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
    @Optional()
    @Inject(ProjectLinkContract)
    private readonly projectLink?: ProjectLinkContract,
  ) {}

  async execute(data: AgentMutationData): Promise<AgentEntity> {
    this.logger.info(`Creating agent with name ${data.name}`);

    const normalizedData = this.normalizeAcpAgent(data);
    const { modelId, acpProviderId, fallbackAcpProviderIds, ...agentData } = normalizedData;
    const agent = await this.agentRepository.createAgent({
      ...agentData,
      ...(modelId ? { model: { id: modelId } } : {}),
      ...(acpProviderId ? { acpProvider: { id: acpProviderId } } : {}),
      ...(fallbackAcpProviderIds !== undefined ? { fallbackAcpProviderIds } : {}),
    });

    if (this.projectLink && agent.scopeProjectId) {
      await this.projectLink.linkAgentToProject(agent.scopeProjectId, agent.id as UUID);
    }

    this.logger.info(`Agent ${agent.id} created`);
    return agent;
  }

  /**
   * ACP is an execution backend, not an agent "owner": the agent's prompt, tools, skills and
   * memory are always the Lilka agent's own. The only thing that never applies to ACP agents is
   * the Lilka model selector (`model`/`fallbackModelIds`) — for ACP, "model" only exists (when
   * the ACP itself exposes it) as a dynamic ACP option stored in `acpOptions`.
   */
  private normalizeAcpAgent(data: AgentMutationData): AgentMutationData {
    const usesExternalAcp = data.type === AgentType.ACP || Boolean(data.acpCommand) || Boolean(data.acpProviderId);
    if (!usesExternalAcp) return data;

    return {
      ...data,
      type: AgentType.ACP,
      model: null,
      modelId: null,
      fallbackModelIds: [],
    };
  }
}
