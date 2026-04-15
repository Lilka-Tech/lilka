import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, type Repository } from 'typeorm';
import { StepEntity } from '../entities/step.entity';
import type { StepCreateData, StepUpdateData } from '../types/step-persistence.type';
import { PinoLogger } from 'nestjs-pino';

export type { StepCreateData, StepUpdateData };

@Injectable()
export class StepRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(StepEntity)
    private readonly repository: Repository<StepEntity>,
  ) {
    this.logger.setContext(StepRepository.name);
  }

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
      where: { id: id as string },
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
    });
  }

  async findByAgency(agencyId: string): Promise<StepEntity[]> {
    return this.repository.find({
      where: { agency: { id: agencyId as string } },
      relations: ['agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
    });
  }

  async findSequenceByAgency(agencyId: string): Promise<StepEntity[]> {
    return this.repository.find({
      where: { agency: { id: agencyId as string }, parent: IsNull() },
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
      agencyId: data.agencyId as string,
      agentId: data.agentId as string,
      subAgencyId: data.subAgencyId as string,
      name: data.name,
      description: data.description,
      order: data.order ?? 0,
      parentId: data.parentId as string,
      numberOfReexecutions: data.numberOfReexecutions,
      isQualityGate: data.isQualityGate,
      returnToStepId: data.returnToStepId as string,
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

    await this.repository.update(id as string, updatePayload);
    return this.findById(id);
  }

  async delete(id: string) {
    return this.repository.delete(id as string);
  }
}
