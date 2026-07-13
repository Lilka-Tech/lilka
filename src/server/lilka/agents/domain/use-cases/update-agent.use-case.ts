import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
};

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    @InjectPinoLogger(UpdateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(id: UUID, data: AgentMutationData): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);

    const currentAgent = await this.agentRepository.findAgentById(id);
    const normalizedData = this.normalizeAcpAgent(currentAgent, data);
    const { modelId, ...agentData } = normalizedData;
    const agent = await this.agentRepository.updateAgent(id, {
      ...agentData,
      ...(modelId !== undefined ? { model: modelId ? { id: modelId } : null } : {}),
    });

    this.logger.info(`Agent with id ${id} updated`);
    return agent;
  }

  /**
   * ACP is an execution backend, not an agent "owner": the agent's prompt, tools, skills and
   * memory are always the Lilka agent's own. The only thing that never applies to ACP agents is
   * the Lilka model selector (`model`/`fallbackModelIds`) — for ACP, "model" only exists (when
   * the ACP itself exposes it) as a dynamic ACP option stored in `acpOptions`.
   */
  private normalizeAcpAgent(currentAgent: AgentEntity, data: AgentMutationData): AgentMutationData {
    const nextType = data.type ?? currentAgent.type;
    const nextAcpCommand = data.acpCommand !== undefined ? data.acpCommand : currentAgent.acpCommand;
    const usesExternalAcp = nextType === AgentType.ACP || Boolean(nextAcpCommand);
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
