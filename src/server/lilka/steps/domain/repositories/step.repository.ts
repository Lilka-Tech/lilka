import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, IsNull, type Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { StepEntity } from '../entities/step.entity';

export type StepCreateData = {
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
};

export type StepUpdateData = {
  id: string;
  name?: string;
  description?: string;
  order?: number;
  agentId?: string | null;
  subAgencyId?: string | null;
  parentId?: string | null;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string | null;
  maxRetries?: number;
};

@Injectable()
export class StepRepository {
  constructor(
    @InjectPinoLogger(StepRepository.name)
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
      where: { id: id as UUID },
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
    });
    this.logger.info('completed');
    return result;
  }

  async findByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyId}`);
    const result = this.repository.find({
      where: { agencyId: agencyId as UUID },
      relations: ['agent', 'subAgency', 'parent', 'parallelChildren', 'returnToStep'],
    });
    this.logger.info('completed');
    return result;
  }

  async findSequenceByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyId}`);
    const result = this.repository.find({
      where: { agencyId: agencyId as UUID, parentId: IsNull() },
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
      agencyId: data.agencyId as UUID,
      agentId: data.agentId as UUID | undefined,
      subAgencyId: data.subAgencyId as UUID | undefined,
      name: data.name,
      description: data.description,
      order: data.order ?? 0,
      parentId: data.parentId as UUID | undefined,
      numberOfReexecutions: data.numberOfReexecutions,
      isQualityGate: data.isQualityGate,
      returnToStepId: data.returnToStepId as UUID | undefined,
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

    await this.repository.update(id as UUID, updatePayload);
    const result = await this.findById(id);
    this.logger.info('completed');
    return result;
  }

  async delete(id: string) {
    this.logger.info(`input=${id}`);
    const result = this.repository.delete(id as UUID);
    this.logger.info('completed');
    return result;
  }

  async findByAgencyIdOrdered(agencyId: string, deep: boolean): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyId} deep=${deep}`);
    const result = await this.repository.find({
      where: { agencyId: agencyId as UUID },
      relations: deep ? ['agent', 'subAgency', 'returnToStep', 'parallelChildren', 'parallelChildren.agent', 'parallelChildren.subAgency'] : [],
      order: { order: 'ASC' },
    });
    this.logger.info('completed');
    return result;
  }

  async findByAgencyIdsOrdered(agencyIds: string[]): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyIds.length} ids`);
    if (agencyIds.length === 0) return [];
    const result = await this.repository.find({
      where: { agencyId: In(agencyIds as UUID[]) },
      order: { order: 'ASC' },
    });
    this.logger.info('completed');
    return result;
  }

  async findRootStepsByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`input=${agencyId}`);
    const result = await this.repository.find({
      where: { agencyId: agencyId as UUID, parentId: IsNull() },
      relations: ['agent', 'subAgency', 'returnToStep', 'parent'],
      order: { order: 'ASC' },
    });
    this.logger.info(`completed`);
    return result;
  }

  async findChildrenByParentId(parentId: string): Promise<StepEntity[]> {
    this.logger.info(`input=${parentId}`);
    const result = await this.repository.find({
      where: { parentId: parentId as UUID },
      relations: ['agent', 'subAgency', 'returnToStep', 'parent'],
      order: { order: 'ASC' },
    });
    this.logger.info(`completed`);
    return result;
  }
}
