import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, type Repository } from 'typeorm';
import type { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';
import type { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import type { CreateStepInput, UpdateStepInput } from '../../inbound/dtos/step.dtos';
import { StepEntity } from '../entities/step.entity';

@Injectable()
export class StepRepository {
  constructor(
    @InjectRepository(StepEntity)
    private readonly repository: Repository<StepEntity>,
  ) {}

  async findAll(
    options: { limit?: number; offset?: number } = {},
  ): Promise<{ data: StepEntity[]; total: number }> {
    const { limit = 50, offset = 0 } = options;
    const [data, total] = await this.repository.findAndCount({
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren'],
      take: limit,
      skip: offset,
    });
    return { data, total };
  }

  async findById(id: string): Promise<StepEntity | null> {
    return this.repository.findOne({
      where: { id },
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren'],
    });
  }

  async findByAgency(agencyId: string): Promise<StepEntity[]> {
    return this.repository.find({
      where: { agency: { id: agencyId } },
      relations: ['agent', 'subAgency', 'parent', 'parallelChildren'],
    });
  }

  async findSequenceByAgency(agencyId: string): Promise<StepEntity[]> {
    return this.repository.find({
      where: { agency: { id: agencyId }, parent: IsNull() },
      relations: ['agent', 'parent', 'subAgency', 'parallelChildren'],
      order: { order: 'ASC' },
    });
  }

  async create(data: CreateStepInput): Promise<StepEntity> {
    const step = this.repository.create({
      agency: { id: data.agencyId } as AgencyEntity,
      agent: data.agentId ? ({ id: data.agentId } as AgentEntity) : undefined,
      subAgency: data.subAgencyId ? ({ id: data.subAgencyId } as AgencyEntity) : undefined,
      name: data.name,
      description: data.description,
      order: data.order ?? 0,
      parent: data.parentId ? ({ id: data.parentId } as StepEntity) : undefined,
      numberOfReexecutions: data.numberOfReexecutions,
    });
    return this.repository.save(step);
  }

  async update(data: UpdateStepInput): Promise<StepEntity | null> {
    const { id, subAgencyId, agentId, ...rest } = data;
    const updatePayload: Record<string, unknown> = { ...rest };

    if (subAgencyId !== undefined) {
      updatePayload.subAgency = subAgencyId
        ? ({ id: subAgencyId } as AgencyEntity)
        : null;
    }

    if (agentId !== undefined) {
      updatePayload.agent = agentId
        ? ({ id: agentId } as AgentEntity)
        : null;
    }

    await this.repository.update(id, updatePayload);
    return this.findById(id);
  }

  async delete(id: string) {
    return this.repository.delete(id);
  }
}
