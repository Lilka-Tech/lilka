import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class CreateAgentUseCase {
  constructor(
    @InjectPinoLogger(CreateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(data: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Creating agent with name ${data.name}`);

    const { modelId, skillIds, ...agentData } = data as DeepPartial<AgentEntity> & { modelId?: string; skillIds?: string[] };
    const agent = await this.agentRepository.createAgent({
      ...agentData,
      ...(modelId ? { model: { id: modelId } } : {}),
      ...(skillIds ? { skills: skillIds.map((id) => ({ id })) } : {}),
    });

    this.logger.info(`Agent ${agent.id} created`);

    return agent;
  }
}
