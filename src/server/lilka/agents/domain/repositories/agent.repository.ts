import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgentEntity } from '../entities/agent.entity';

const AGENT_RELATIONS = ['model', 'model.provider', 'skills'] as const;
const AGENT_EXPORT_RELATIONS = ['model', 'model.provider', 'skills', 'skills.group'] as const;

@Injectable()
export class AgentRepository {
  constructor(
    @InjectRepository(AgentEntity)
    private readonly repository: Repository<AgentEntity>,
    private readonly logger: PinoLogger,
  ) {}

  async findAll(): Promise<AgentEntity[]> {
    this.logger.info('Querying all agents');

    const agents = await this.repository.find({ relations: [...AGENT_RELATIONS] });

    this.logger.info(`Found ${agents.length} agents`);

    return agents;
  }

  async findById(id: string): Promise<AgentEntity | null> {
    this.logger.info(`Querying agent with id ${id}`);

    const agent = await this.repository.findOne({
      where: { id: id as UUID },
      relations: [...AGENT_RELATIONS],
    });

    this.logger.info(`Agent with id ${id} ${agent ? 'found' : 'not found'}`);

    return agent;
  }

  async findByIdBare(id: string): Promise<AgentEntity | null> {
    this.logger.info(`Querying bare agent with id ${id}`);

    const agent = await this.repository.findOne({ where: { id: id as UUID } });

    this.logger.info(`Bare agent with id ${id} ${agent ? 'found' : 'not found'}`);

    return agent;
  }

  async findByIdWithExportRelations(id: string): Promise<AgentEntity | null> {
    this.logger.info(`Querying export agent with id ${id}`);

    const agent = await this.repository.findOne({
      where: { id: id as UUID },
      relations: [...AGENT_EXPORT_RELATIONS],
    });

    this.logger.info(`Export agent with id ${id} ${agent ? 'found' : 'not found'}`);

    return agent;
  }

  create(data: Partial<AgentEntity>): AgentEntity {
    this.logger.info(`Creating agent draft with data ${JSON.stringify(data)}`);

    const agent = this.repository.create(data);

    this.logger.info(`Agent draft for ${data.name ?? 'unknown'} created`);

    return agent;
  }

  async save(agent: AgentEntity): Promise<AgentEntity> {
    this.logger.info(`Saving agent ${agent.id ?? agent.name}`);

    const result = await this.repository.save(agent);

    this.logger.info(`Agent ${result.id} saved`);

    return result;
  }

  async remove(agent: AgentEntity): Promise<void> {
    this.logger.info(`Removing agent ${agent.id}`);

    await this.repository.remove(agent);

    this.logger.info(`Agent ${agent.id} removed`);
  }
}
