import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial, QueryDeepPartialEntity, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentEntity } from '../entities/agent.entity';

@Injectable()
export class AgentRepository {
  private readonly agentRelations = [
    'model',
    'model.provider',
    'skills',
    'skills.group',
    'toolCallPermissions',
    'toolCallPermissions.tool',
    'toolCallPermissions.mcp',
  ] as const;

  constructor(
    @InjectRepository(AgentEntity)
    private readonly repository: Repository<AgentEntity>,
    @InjectPinoLogger(AgentRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAllAgents(): Promise<AgentEntity[]> {
    this.logger.info('Querying all agents');

    const agents = await this.repository.find({ relations: [...this.agentRelations] });

    this.logger.info(`Found ${agents.length} agents`);

    return agents;
  }

  async findAgentById(id: UUID): Promise<AgentEntity> {
    this.logger.info(`Querying agent with id ${id}`);

    const agent = await this.repository.findOne({
      where: { id },
      relations: [...this.agentRelations],
    });

    if (!agent) {
      this.logger.info(`Agent with id ${id} not found`);
      throw new NotFoundException(`Agent with id ${id} not found`);
    }

    this.logger.info(`Agent with id ${id} found`);

    return agent;
  }

  async createAgent(agent: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Creating agent with data ${JSON.stringify(agent)}`);

    const result = await this.repository.save(agent);

    this.logger.info(`Agent ${result.id} created`);

    return result;
  }

  async deleteAgent(id: UUID): Promise<AgentEntity> {
    this.logger.info(`Deleting agent with id ${id}`);

    const agent = await this.findAgentById(id);

    if (!agent) {
      this.logger.info(`Agent with id ${id} not found`);
      throw new NotFoundException(`Agent with id ${id} not found`);
    }

    await this.repository.delete(id);

    this.logger.info(`Agent with id ${id} deleted`);

    return agent;
  }

  async updateAgent(id: UUID, data: DeepPartial<AgentEntity>): Promise<AgentEntity> {
    this.logger.info(`Updating agent with id ${id}`);

    await this.repository.update(id, data as QueryDeepPartialEntity<AgentEntity>);

    this.logger.info(`Agent ${id} updated`);

    return await this.findAgentById(id);
  }
}
