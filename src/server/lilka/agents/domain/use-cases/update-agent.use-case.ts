import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
  skillIds?: string[];
};

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    @InjectPinoLogger(UpdateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(id: UUID, data: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);

    const currentAgent = await this.agentRepository.findAgentById(id);
    const normalizedData = this.normalizeAcpAgent(currentAgent, data);
    const { modelId, skillIds, ...agentData } = normalizedData;
    const agent = await this.agentRepository.updateAgent(id, {
      ...agentData,
      ...(modelId !== undefined ? { model: modelId ? { id: modelId } : null } : {}),
      ...(skillIds ? { skills: skillIds.map((skillId) => ({ id: skillId })) } : {}),
    });

    this.logger.info(`Agent with id ${id} updated`);

    return agent;
  }

  private normalizeAcpAgent(currentAgent: AgentEntity, data: DeepPartial<AgentEntity>): AgentMutationData {
    const nextType = data.type ?? currentAgent.type;
    const nextAcpCommand = data.acpCommand !== undefined ? data.acpCommand : currentAgent.acpCommand;
    const usesExternalAcp = nextType === AgentType.ACP || Boolean(nextAcpCommand);
    if (!usesExternalAcp) return data;

    return {
      ...data,
      type: AgentType.ACP,
      systemPrompt: null,
      model: null,
      modelId: null,
      skills: [],
      skillIds: [],
      toolCallPermissions: [],
    };
  }
}
