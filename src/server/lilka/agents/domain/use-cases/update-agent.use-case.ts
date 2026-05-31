import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';
import { AgentRepository } from '../repositories/agent.repository';

@Injectable()
export class UpdateAgentUseCase {
  constructor(
    @InjectPinoLogger(UpdateAgentUseCase.name)
    private readonly logger: PinoLogger,
    private readonly agentRepository: AgentRepository,
  ) {}

  async execute(id: UUID, data: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);

    const { modelId, skillIds, ...agentData } = data as DeepPartial<AgentEntity> & { modelId?: string | null; skillIds?: string[] };
    const agent = await this.agentRepository.updateAgent(id, {
      ...agentData,
      ...(modelId !== undefined ? { model: modelId ? { id: modelId } : null } : {}),
      ...(skillIds ? { skills: skillIds.map((skillId) => ({ id: skillId })) } : {}),
    });

    this.logger.info(`Agent with id ${id} updated`);

    return agent;
  }
}
