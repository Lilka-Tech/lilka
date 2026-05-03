import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { In, IsNull, type Repository } from 'typeorm';
import type { StepCreateData, StepUpdateData } from '../dtos/step.dto';
import { StepEntity } from '../entities/step.entity';

export type { StepCreateData, StepUpdateData };

@Injectable()
export class StepRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(StepEntity)
    private readonly repository: Repository<StepEntity>,
  ) {}

  async findAll(options: { limit?: number; offset?: number } = {}): Promise<{ data: StepEntity[]; total: number }> {
    this.logger.info(`input=${JSON.stringify(options)}`);
    const { limit = 50, offset = 0 } = options;
    const [data, total] = await this.repository.findAndCount({
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
      take: limit,
      skip: offset,
    });
    const result = { data, total };
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<StepEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.repository.findOne({
      where: { id: id as string },
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
    });
    this.logger.info('completed');
    return result;
  }

  async findByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyId}`);
    const result = this.repository.find({
      where: { agency: { id: agencyId as string } },
      relations: ['agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
    });
    this.logger.info('completed');
    return result;
  }

  async findSequenceByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyId}`);
    const result = this.repository.find({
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
    this.logger.info('completed');
    return result;
  }

  async create(data: StepCreateData): Promise<StepEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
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
    const result = this.repository.save(step);
    this.logger.info('completed');
    return result;
  }

  async update(data: StepUpdateData): Promise<StepEntity | null> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const { id, ...rest } = data;
    const updatePayload: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined) updatePayload[key] = value;
    }

    await this.repository.update(id as string, updatePayload);
    const result = await this.findById(id);
    this.logger.info('completed');
    return result;
  }

  async delete(id: string) {
    this.logger.info(`input=${id}`);
    const result = this.repository.delete(id as string);
    this.logger.info('completed');
    return result;
  }

  async findByAgencyIdOrdered(agencyId: string, deep: boolean): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyId} deep=${deep}`);
    const result = await this.repository.find({
      where: { agencyId },
      relations: deep ? ['agent', 'subAgency', 'parallelChildren', 'parallelChildren.agent', 'parallelChildren.subAgency'] : [],
      order: { order: 'ASC' },
    });
    this.logger.info('completed');
    return result;
  }

  async findByAgencyIdsOrdered(agencyIds: string[]): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyIds.length} ids`);
    if (agencyIds.length === 0) return [];
    const result = await this.repository.find({
      where: { agencyId: In(agencyIds) },
      order: { order: 'ASC' },
    });
    this.logger.info('completed');
    return result;
  }

  async findRootStepsByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyId}`);
    const result = await this.repository.find({
      where: { agencyId, parentId: IsNull() },
      relations: ['agent', 'subAgency', 'returnToStep', 'parent'],
      order: { order: 'ASC' },
    });
    this.logger.info(`completed`);
    return result;
  }

  async findChildrenByParentId(parentId: string): Promise<StepEntity[]> {
    this.logger.info(`input=${parentId}`);
    const result = await this.repository.find({
      where: { parentId },
      relations: ['agent', 'subAgency', 'returnToStep', 'parent'],
      order: { order: 'ASC' },
    });
    this.logger.info(`completed`);
    return result;
  }
}
