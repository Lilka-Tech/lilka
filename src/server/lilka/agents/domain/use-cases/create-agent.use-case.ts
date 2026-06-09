import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

type AgentMutationData = DeepPartial<AgentEntity> & {
  modelId?: string | null;
  skillIds?: string[];
};

@Injectable()
export class CreateAgentUseCase {
  constructor(
    @InjectPinoLogger(CreateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(data: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Creating agent with name ${data.name}`);

    const normalizedData = this.normalizeAcpAgent(data);
    const { modelId, skillIds, ...agentData } = normalizedData;
    const agent = await this.agentRepository.createAgent({
      ...agentData,
      ...(modelId ? { model: { id: modelId } } : {}),
      ...(skillIds ? { skills: skillIds.map((id) => ({ id })) } : {}),
    });

    this.logger.info(`Agent ${agent.id} created`);

    return agent;
  }

  private normalizeAcpAgent(data: DeepPartial<AgentEntity>): AgentMutationData {
    const usesExternalAcp = data.type === AgentType.ACP || Boolean(data.acpCommand);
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
