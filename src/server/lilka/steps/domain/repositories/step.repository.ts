import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, type Repository } from 'typeorm';
import { StepEntity } from '../entities/step.entity';
import { PinoLogger } from 'nestjs-pino';

export interface StepCreateData {
  agencyId: string;
  agentId?: string;
  subAgencyId?: string;
  name: string;
  description?: string;
  order?: number;
  parentId?: string;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string;
  maxRetries?: number;
}

export interface StepUpdateData {
  id: string;
  name?: string;
  description?: string;
  order?: number;
  agentId?: string;
  subAgencyId?: string | null;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string | null;
  maxRetries?: number;
}

@Injectable()
export class StepRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(StepEntity)
    private readonly repository: Repository<StepEntity>,
  ) {
    this.logger.setContext(StepRepository.name);}

  async findAll(
    options: { limit?: number; offset?: number } = {},
  ): Promise<{ data: StepEntity[]; total: number }> {
    this.logger.info('Fetching all steps from DB');
    const { limit = 50, offset = 0 } = options;
    const [data, total] = await this.repository.findAndCount({
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
      take: limit,
      skip: offset,
    });
    return { data, total };
  }

  async findById(id: string): Promise<StepEntity | null> {
    this.logger.info(`Fetching step ${id} from DB`);
    return this.repository.findOne({
      where: { id },
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
    });
  }

  async findByAgency(agencyId: string): Promise<StepEntity[]> {
    return this.repository.find({
      where: { agency: { id: agencyId } },
      relations: ['agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
    });
  }

  async findSequenceByAgency(agencyId: string): Promise<StepEntity[]> {
    return this.repository.find({
      where: { agency: { id: agencyId }, parent: IsNull() },
      relations: [
        'agent',
        'agent.model',
        'agent.model.provider',
        'parent',
        'subAgency',
        'parallelChildren',
        'parallelChildren.agent',
        'parallelChildren.agent.model',
        'parallelChildren.agent.model.provider',
        'returnToStep',
      ],
      order: { order: 'ASC' },
    });
  }

  async create(data: StepCreateData): Promise<StepEntity> {
    const step = this.repository.create({
      agencyId: data.agencyId,
      agentId: data.agentId,
      subAgencyId: data.subAgencyId,
      name: data.name,
      description: data.description,
      order: data.order ?? 0,
      parentId: data.parentId,
      numberOfReexecutions: data.numberOfReexecutions,
      isQualityGate: data.isQualityGate,
      returnToStepId: data.returnToStepId,
      maxRetries: data.maxRetries,
    });
    return this.repository.save(step);
  }

  async update(data: StepUpdateData): Promise<StepEntity | null> {
    const { id, ...rest } = data;
    const updatePayload: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined) updatePayload[key] = value;
    }

    await this.repository.update(id, updatePayload);
    return this.findById(id);
  }

  async delete(id: string) {
    return this.repository.delete(id);
  }
}
